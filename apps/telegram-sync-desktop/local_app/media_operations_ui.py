"""Windows views for Telegram downloads and manual forwarding."""

import asyncio
from datetime import datetime, timezone
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

from .design import card, heading, table
from .explorer_ui import SourcePicker
from .engine import safe_error
from .forward_jobs import ForwardJobs
from .media_operations import FOLDERS


class DownloadTab:
    def __init__(self, window, parent, operations):
        self.window = window
        self.operations = operations
        self.downloading = False
        self.source = self.topic = None
        self.frame = ttk.Frame(parent)
        heading(self.frame, 'TELEGRAM', 'Baixar mídias',
                'Salve as mídias de um canal, grupo ou tópico em pastas no seu computador.')
        options = card(self.frame, 'Origem e destino dos arquivos')
        self.picker = SourcePicker(window, options, self.change_source)
        self.picker.frame.pack(fill='x')
        folder = ttk.Frame(options, style='Card.TFrame')
        folder.pack(fill='x', pady=(12, 6))
        self.folder = tk.StringVar()
        self.folder_entry = ttk.Entry(folder, textvariable=self.folder, state='readonly')
        self.folder_entry.pack(side='left', fill='x', expand=True)
        window.button(folder, 'Escolher pasta', self.choose_folder, side='right')
        self.limit = tk.StringVar(value='500')
        limit = ttk.Frame(options, style='Card.TFrame')
        limit.pack(fill='x', pady=(6, 10))
        ttk.Label(limit, text='Quantas mensagens recentes verificar?', style='Card.TLabel').pack(side='left', padx=(0, 8))
        ttk.Spinbox(limit, from_=1, to=5000, textvariable=self.limit, width=8).pack(side='left')
        ttk.Label(options, text='Tipos de mídia', style='CardHeading.TLabel').pack(anchor='w')
        categories = ttk.Frame(options, style='Card.TFrame')
        categories.pack(fill='x', pady=(4, 10))
        self.categories = {}
        for column, (key, name) in enumerate(FOLDERS.items()):
            value = self.categories[key] = tk.BooleanVar(value=True)
            ttk.Checkbutton(categories, text=name, variable=value, command=self.update_buttons).grid(
                row=column // 4, column=column % 4, sticky='w', padx=(0, 14), pady=3,
            )
        actions = ttk.Frame(options, style='Card.TFrame')
        actions.pack(fill='x')
        self.start_button = ttk.Button(actions, text='Baixar / retomar', style='Primary.TButton', command=self.start)
        self.start_button.pack(side='left')
        self.pause_button = ttk.Button(actions, text='Pausar', command=self.pause)
        self.pause_button.pack(side='left', padx=8)
        self.outcome = tk.StringVar(value='Ao retomar na mesma pasta, os arquivos completos são reaproveitados.')
        ttk.Label(options, textvariable=self.outcome, wraplength=800, style='CardMuted.TLabel').pack(anchor='w', pady=(8, 0))
        self.update_buttons()

    def change_source(self, source, topic):
        self.source, self.topic = source, topic
        if hasattr(self, 'start_button'):
            self.update_buttons()

    def clear(self):
        self.picker.clear()
        self.outcome.set('Ao retomar na mesma pasta, os arquivos completos são reaproveitados.')

    def choose_folder(self):
        folder = filedialog.askdirectory(parent=self.window.root, mustexist=True)
        if folder:
            self.folder.set(folder)
            self.update_buttons()

    def update_buttons(self):
        if not self.window.busy:
            self.downloading = False
        ready = self.source and self.folder.get() and any(value.get() for value in self.categories.values())
        self.start_button.configure(state='normal' if ready and not self.window.busy else 'disabled')
        self.pause_button.configure(state='normal' if self.window.busy and self.downloading else 'disabled')

    def start(self):
        if self.window.busy or not self.source or not self.folder.get():
            return
        try:
            limit = int(self.limit.get())
        except ValueError:
            limit = 0
        if not 1 <= limit <= 5000:
            self.window.notify('Informe um limite de mensagens entre 1 e 5.000.', error=True)
            return
        categories = [key for key, value in self.categories.items() if value.get()]
        self.downloading = True
        self.outcome.set('Verificando as mensagens mais recentes…')

        def complete(result):
            saved, existing, scanned, paused = result
            self.downloading = False
            label = 'Download pausado.' if paused else 'Download concluído.'
            self.outcome.set(f'{label} {saved} salvos, {existing} já existentes em {scanned} mensagens verificadas.')

        self.window.dispatch(self.operations.download(
            self.source.peer_id, self.topic.id if self.topic else None, self.folder.get(), categories, limit,
        ), complete)
        self.update_buttons()

    def pause(self):
        self.operations.cancel.set()
        self.pause_button.configure(state='disabled')
        self.outcome.set('Pausando o download…')


JOB_LABELS = {
    'pending': 'Aguardando', 'running': 'Em andamento', 'paused': 'Pausada',
    'cancelled': 'Cancelada', 'completed': 'Concluída', 'failed': 'Falhou',
    'partial': 'Concluída com falhas',
}
ITEM_LABELS = {
    'pending': 'Pendente', 'sending': 'Em envio', 'sent': 'Enviada',
    'failed': 'Falhou', 'error': 'Falhou', 'uncertain': 'Conferir no destino',
}


def _chat_name(chat, topic):
    return f'{chat.title} › {topic.title}' if topic else chat.title


def _options_text(hidden, captions, albums):
    return ' · '.join((
        'Nomes ocultos' if hidden else 'Autores visíveis',
        'Legendas preservadas' if captions else 'Legendas removidas',
        'Álbuns agrupados' if albums else 'Mídias separadas',
    ))


class ForwardTab:
    def __init__(self, window, parent, operations, *, clone_only=False):
        self.clone_only = clone_only
        self.window = window
        self.operations = operations
        self.jobs = ForwardJobs(window.runtime.engine)
        self.source = self.source_topic = self.destination = self.destination_topic = None
        self.cursor = self.active_id = self.snapshot = self.control = None
        self.records = {}
        self.offset = 0
        self.has_older = False
        self.frame = ttk.Frame(parent)
        heading(self.frame, 'TELEGRAM', 'Clonar canal ou grupo' if clone_only else 'Encaminhamento de contingência',
                'Copie o histórico completo disponível entre espaços que você administra.' if clone_only else 'Envie mensagens e mídias entre seus grupos e canais e acompanhe o resultado.')
        choices = card(self.frame, 'Origem e destino')
        selectors = ttk.Frame(choices, style='Card.TFrame')
        selectors.pack(fill='x')
        panels = []
        for label in ('Origem', 'Destino'):
            panel = ttk.Frame(selectors, style='Card.TFrame')
            ttk.Label(panel, text=label, style='CardHeading.TLabel').pack(anchor='w')
            panels.append(panel)
        for index, panel in enumerate(panels):
            selectors.columnconfigure(index, weight=1, uniform='chat')
            panel.grid(row=1, column=index, sticky='new', padx=(0, 10) if not index else (10, 0))
        def resize_chats(event):
            narrow = event.width < 680
            for index, panel in enumerate(panels):
                panel.grid_configure(row=index if narrow else 0, column=0 if narrow else index,
                                     columnspan=2 if narrow else 1, pady=(6, 0),
                                     padx=(0, 0) if narrow else ((0, 10) if not index else (10, 0)))
        selectors.bind('<Configure>', resize_chats)
        self.source_picker = SourcePicker(window, panels[0], self.change_source,
                                          include_protected=clone_only, all_pages=clone_only)
        self.destination_picker = SourcePicker(window, panels[1], self.change_destination,
                                              include_protected=True, destination_only=True, all_pages=clone_only)
        for picker in (self.source_picker, self.destination_picker):
            picker.frame.pack(fill='x')

        messages = card(self.frame, 'Conteúdo')
        self.mode = tk.StringVar(value='manual')
        modes = ttk.Frame(messages, style='Card.TFrame')
        if not clone_only:
            modes.pack(fill='x')
        for value, label in [('manual', 'Selecionar mensagens'), ('range', 'Usar intervalo')]:
            ttk.Radiobutton(modes, text=label, variable=self.mode, value=value).pack(side='left', padx=(0, 12))
        self.content = ttk.Frame(messages, style='Card.TFrame')
        self.content.pack(fill='x', pady=6)
        self.manual = ttk.Frame(self.content, style='Card.TFrame')
        actions = ttk.Frame(self.manual, style='Card.TFrame')
        actions.pack(fill='x')
        self.preview_button = ttk.Button(actions, text='Carregar mensagens', command=self.preview)
        self.more_button = ttk.Button(actions, text='Carregar anteriores', command=lambda: self.preview(True))
        self.select_all = ttk.Button(actions, text='Selecionar todas', command=lambda: self.tree.selection_set(self.tree.get_children()))
        self.select_none = ttk.Button(actions, text='Desmarcar todas', command=lambda: self.tree.selection_remove(self.tree.selection()))
        for button in (self.preview_button, self.more_button, self.select_all, self.select_none):
            button.pack(side='left', padx=(0, 6))
        self.tree = table(self.manual, (('id', 'Mensagem', 88), ('date', 'Data', 140),
            ('kind', 'Tipo', 100), ('text', 'Texto ou legenda', 410)), height=6)
        self.tree.configure(selectmode='extended')
        self.tree.bind('<<TreeviewSelect>>', lambda _: self.update_buttons())
        self.outcome = tk.StringVar(value='Escolha uma origem para carregar as mensagens.')
        ttk.Label(self.manual, textvariable=self.outcome, style='CardMuted.TLabel').pack(anchor='w')
        self.range_panel = ttk.Frame(self.content, style='Card.TFrame')
        self.first, self.last = tk.StringVar(), tk.StringVar()
        for label, value in [('Número da mensagem inicial', self.first), ('Número da mensagem final', self.last)]:
            ttk.Label(self.range_panel, text=label, style='Card.TLabel').pack(side='left', padx=(0, 6))
            ttk.Entry(self.range_panel, textvariable=value, width=12).pack(side='left', padx=(0, 12))

        self.author, self.captions, self.albums = (tk.BooleanVar(value=True) for _ in range(3))
        options = ttk.Frame(messages, style='Card.TFrame')
        if not clone_only:
            options.pack(fill='x', pady=6)
        for value, label in [(self.author, 'Ocultar nomes dos autores'), (self.captions, 'Preservar legendas'),
                             (self.albums, 'Manter álbuns agrupados')]:
            check = ttk.Checkbutton(options, text=label, variable=value)
            check.pack(side='left', padx=(0, 12))
            if value is self.captions:
                self.caption_check = check
        self.selection_info = tk.StringVar()
        ttk.Label(messages, textvariable=self.selection_info, style='CardMuted.TLabel').pack(anchor='w')
        self.send_button = ttk.Button(messages, text='Clonar histórico completo' if clone_only else 'Revisar encaminhamento', style='Primary.TButton', command=self.confirm)
        self.send_button.pack(anchor='w', pady=(6, 0))

        progress = card(self.frame, 'Progresso')
        self.progress = ttk.Progressbar(progress, maximum=100)
        self.progress.pack(fill='x')
        self.progress_text = tk.StringVar(value='Nenhuma operação em andamento.')
        ttk.Label(progress, textvariable=self.progress_text, style='CardMuted.TLabel', wraplength=720).pack(anchor='w', pady=5)
        self.cancel_button = ttk.Button(progress, text='Cancelar operação', command=self.cancel)
        self.cancel_button.pack(anchor='w')

        history = card(self.frame, 'Histórico')
        bar = ttk.Frame(history, style='Card.TFrame')
        bar.pack(fill='x')
        self.refresh_button = ttk.Button(bar, text='Atualizar histórico', command=self.history)
        self.older_button = ttk.Button(bar, text='Mais antigas', command=lambda: self.history(more=True))
        self.detail_button = ttk.Button(bar, text='Ver detalhes', command=self.details)
        self.resume_button = ttk.Button(bar, text='Continuar operação', command=self.resume)
        self.repeat_button = ttk.Button(bar, text='Repetir operação', command=self.repeat)
        for button in (self.refresh_button, self.older_button, self.detail_button, self.resume_button, self.repeat_button):
            if not clone_only or button is not self.repeat_button:
                button.pack(side='left', padx=(0, 6))
        self.history_tree = table(history, (('date', 'Data', 115), ('source', 'Origem', 150),
            ('dest', 'Destino', 150), ('status', 'Situação', 130), ('sent', 'Enviadas', 75), ('errors', 'Falhas', 70)), height=4)
        self.history_tree.bind('<<TreeviewSelect>>', lambda _: self.select_history())
        self.history_tree.bind('<Double-1>', lambda _: self.details())
        self.detail_panel = ttk.Frame(history, style='Card.TFrame')
        self.detail_text = tk.StringVar()
        ttk.Label(self.detail_panel, textvariable=self.detail_text, style='CardMuted.TLabel', wraplength=780).pack(anchor='w')
        self.only_errors = tk.BooleanVar(value=False)
        ttk.Checkbutton(self.detail_panel, text='Mostrar apenas falhas', variable=self.only_errors,
                        command=self.details).pack(anchor='w')
        self.items = table(self.detail_panel, (('source', 'Mensagem original', 120), ('dest', 'Mensagem no destino', 130),
            ('status', 'Situação', 110), ('error', 'Detalhes', 350)), height=6)
        paging = ttk.Frame(self.detail_panel, style='Card.TFrame')
        paging.pack(fill='x')
        self.previous = ttk.Button(paging, text='Anteriores', command=lambda: self.details(max(0, self.offset - 100)))
        self.next = ttk.Button(paging, text='Próximas', command=lambda: self.details(self.offset + 100))
        self.previous.pack(side='left')
        self.next.pack(side='left', padx=6)
        self.mode.trace_add('write', lambda *_: self.show_mode())
        for value in (self.first, self.last, self.author):
            value.trace_add('write', lambda *_: self.update_buttons())
        self.show_mode()

    def show_mode(self):
        for panel in (self.manual, self.range_panel):
            panel.pack_forget()
        if not self.clone_only:
            (self.manual if self.mode.get() == 'manual' else self.range_panel).pack(fill='x')
        self.update_buttons()

    def change_source(self, source, topic):
        self.source, self.source_topic = source, topic
        self.cursor = None
        if hasattr(self, 'tree'):
            self.tree.delete(*self.tree.get_children())
            self.first.set('')
            self.last.set('')
            self.outcome.set('Carregue as mensagens da origem selecionada.')
            self.update_buttons()

    def change_destination(self, source, topic):
        self.destination, self.destination_topic = source, topic
        if hasattr(self, 'tree'):
            self.update_buttons()

    def clear(self):
        self.active_id = self.control = self.snapshot = None
        self.source_picker.clear()
        self.destination_picker.clear()
        self.author.set(True)
        self.captions.set(True)
        self.albums.set(True)
        self.mode.set('manual')
        self.records.clear()
        self.has_older = False
        self.history_tree.delete(*self.history_tree.get_children())
        self.items.delete(*self.items.get_children())
        self.detail_panel.pack_forget()
        self.progress.configure(value=0)
        self.progress_text.set('Nenhuma operação em andamento.')
        self.update_buttons()

    def selection(self):
        if self.clone_only:
            return (None, None, None) if self.source else None
        if self.mode.get() == 'manual':
            ids = sorted(int(value) for value in self.tree.selection())
            return (ids, None, None) if ids else None
        try:
            first, last = int(self.first.get()), int(self.last.get())
        except ValueError:
            return None
        return (None, first, last) if 0 < first <= last <= 2147483647 else None

    def selected_job(self):
        selected = self.history_tree.selection()
        return self.records.get(int(selected[0])) if selected else None

    def update_buttons(self):
        idle = not self.window.busy and self.active_id is None
        manual = self.mode.get() == 'manual'
        selection = self.selection()
        same_chat = self.source and self.destination and self.source.peer_id == self.destination.peer_id
        target = self.destination and (not self.destination.forum or self.destination_topic)
        protected_origin = bool(self.source and getattr(self.source, 'protected', False))
        if protected_origin:
            info = ('Origem com proteção do Telegram. Se você é proprietário, desative Restringir salvamento de conteúdo nas configurações do grupo ou canal e recarregue a lista. A proteção do destino não impede recebimento.')
        elif same_chat:
            info = 'O destino precisa ser diferente da origem.'
        elif self.clone_only:
            info = 'Todo o histórico disponível até o momento da confirmação; textos, links, legendas e álbuns preservados quando suportados.'
        elif manual:
            info = f'{len(selection[0]) if selection else 0} mensagens selecionadas.'
        else:
            info = 'As duas extremidades fazem parte do intervalo.' if selection else 'Informe um intervalo válido de mensagens.'
        self.selection_info.set(info)
        if not self.author.get():
            self.captions.set(True)
        job = self.selected_job()
        for button, enabled in (
            (self.preview_button, idle and self.source), (self.more_button, idle and self.cursor),
            (self.send_button, idle and self.source and target and not same_chat and selection and not protected_origin),
            (self.select_all, idle), (self.select_none, idle),
            (self.caption_check, self.author.get()), (self.refresh_button, idle),
            (self.older_button, idle and self.has_older),
            (self.cancel_button, self.active_id is not None and self.control is None),
            (self.detail_button, idle and job), (self.resume_button, idle and job and job['status'] in ('paused','pending')),
            (self.repeat_button, not self.clone_only and idle and job and job['status'] in ('completed','partial','failed','cancelled')),
        ):
            button.configure(state='normal' if enabled else 'disabled')

    def preview(self, more=False):
        if self.window.busy or not self.source or more and not self.cursor:
            return
        if not more:
            self.cursor = None
            self.tree.delete(*self.tree.get_children())
        original = (self.source, self.source_topic)
        self.outcome.set('Carregando mensagens…')

        def complete(result):
            if original != (self.source, self.source_topic):
                return
            rows, self.cursor = result
            for item in rows:
                if not self.tree.exists(str(item.id)):
                    self.tree.insert('', 'end', iid=str(item.id), values=(item.id, item.date, item.kind, item.text))
            self.outcome.set(f'{len(self.tree.get_children())} mensagens carregadas. Use Ctrl ou Shift para selecionar várias.')
            self.update_buttons()

        self.window.dispatch(self.operations.preview(
            self.source.peer_id, self.source_topic.id if self.source_topic else None, self.cursor or 0,
        ), complete)

    def confirm(self):
        self.update_buttons()
        if self.send_button.instate(['disabled']):
            return
        ids, first, last = self.selection()
        origin = _chat_name(self.source, self.source_topic)
        target = _chat_name(self.destination, self.destination_topic)
        if self.clone_only:
            if messagebox.askyesno('Confirmar clonagem', f'{origin} → {target}\n\nCopiar todo o histórico disponível, do mais antigo ao mais recente?\nUse um destino vazio para evitar duplicatas externas. Conteúdo protegido ou incompatível não será copiado.\nConfirme que tem autorização para republicar.', parent=self.window.root, default='no'):
                self.window.dispatch(self.jobs.create_clone(self.source.peer_id,self.source_topic.id if self.source_topic else None,self.destination.peer_id,self.destination_topic.id if self.destination_topic else None,confirmed=True,source_name=origin,destination_name=target),self.run)
            return
        count = f'{len(ids)} mensagens' if ids else f'Mensagens de #{first} até #{last}'
        options = _options_text(self.author.get(), self.captions.get(), self.albums.get())
        if messagebox.askyesno('Confirmar encaminhamento', f'{origin} → {target}\n{count}\n\n{options}\n\nIniciar o envio?',
                                parent=self.window.root, default='no'):
            self.window.dispatch(self.jobs.create(
                self.source.peer_id, self.source_topic.id if self.source_topic else None,
                self.destination.peer_id, self.destination_topic.id if self.destination_topic else None,
                ids, first_id=first, last_id=last, hide_author=self.author.get(), preserve_captions=self.captions.get(),
                preserve_albums=self.albums.get(), confirmed=True, source_name=origin, destination_name=target,
            ), self.run)

    def run(self, job_id):
        self.active_id = job_id
        self.control = self.snapshot = None
        self.progress.configure(value=0)
        self.progress_text.set('Preparando mensagens…')
        self.window.scroll_to(self.progress)

        async def process():
            try:
                await self.jobs.run(job_id)
                return await self.jobs.detail(job_id, limit=1), None
            except Exception as error:
                return None, safe_error(error)

        def complete(result):
            self.active_id = self.control = self.snapshot = None
            job, error = result
            if error:
                self.progress_text.set(error)
            else:
                self.render_progress(job)
            self.history(finished=job_id)

        self.window.dispatch(process(), complete)

    def cancel(self):
        if self.active_id is None or self.control is not None:
            return
        self.control = asyncio.run_coroutine_threadsafe(self.jobs.cancel(self.active_id), self.window.runtime.loop)
        self.progress_text.set('Cancelando. O envio em andamento pode terminar.')
        self.update_buttons()

    def tick(self):
        if self.active_id is None or self.window.closing:
            return
        if self.control is not None and self.control.done():
            try:
                self.control.result()
            except Exception as error:
                self.control = None
                self.progress_text.set(safe_error(error))
                self.update_buttons()
        if self.snapshot is None:
            self.snapshot = asyncio.run_coroutine_threadsafe(
                self.jobs.detail(self.active_id, limit=1), self.window.runtime.loop)
        elif self.snapshot.done():
            try:
                self.render_progress(self.snapshot.result())
            except Exception as error:
                self.progress_text.set(safe_error(error))
            self.snapshot = None

    def render_progress(self, job):
        total, done = job['total'], job['processed']
        percent = 100 * done // total if total else 0
        self.progress.configure(value=percent)
        status = JOB_LABELS.get(job['status'], 'Preparando')
        if job['status'] == 'completed' and job['errors']:
            status = 'Concluída com falhas'
        if job['status'] == 'running' and not job['discovered']:
            status = 'Buscando mensagens do intervalo'
        if self.control is not None and job['status'] == 'running':
            status = 'Cancelamento solicitado'
        started = job.get('started_at')
        elapsed = ''
        if started:
            end = datetime.fromisoformat(job['completed_at']) if job.get('completed_at') else datetime.now(timezone.utc)
            seconds = max(0, int((end - datetime.fromisoformat(started)).total_seconds()))
            elapsed = f' · {seconds // 60:02d}:{seconds % 60:02d}'
        attribution = ' · Nomes dos autores ocultos' if job['hide_author'] and job['success'] else ''
        self.progress_text.set(f"{status} · {percent}% · {done} de {total} processadas · "
                               f"{job['success']} enviadas · {job['errors']} falhas{elapsed}{attribution}"
                               + (f"\n{job['error']}" if job.get('error') else ''))

    def history(self, finished=None, more=False):
        if self.window.busy:
            return

        def complete(rows):
            if not more:
                self.records.clear()
                self.history_tree.delete(*self.history_tree.get_children())
                self.detail_panel.pack_forget()
            self.has_older = len(rows) == 100
            for job in rows:
                if job['id'] in self.records:
                    continue
                self.records[job['id']] = job
                when = datetime.fromisoformat(job['created_at']).astimezone().strftime('%d/%m/%Y %H:%M')
                self.history_tree.insert('', 'end', iid=str(job['id']), values=(
                    when, job['source_name'], job['destination_name'], JOB_LABELS.get(job['status'], 'Aguardando'),
                    job['success'], job['errors']))
            if finished in self.records:
                self.history_tree.selection_set(str(finished))
            self.update_buttons()

        options = {'clones_only': True} if self.clone_only else {}
        self.window.dispatch(self.jobs.history(offset=len(self.records) if more else 0, **options), complete)

    def select_history(self):
        self.detail_panel.pack_forget()
        self.update_buttons()

    def details(self, offset=0):
        job = self.selected_job()
        if self.window.busy or not job:
            return

        def complete(result):
            if self.selected_job() != job:
                return
            self.offset = offset
            self.detail_text.set(
                f"{result['source_name']} → {result['destination_name']}\n"
                + _options_text(result['hide_author'], result['preserve_captions'], result['preserve_albums'])
                + (f"\n{result['error']}" if result.get('error') else ''))
            self.items.delete(*self.items.get_children())
            for item in result['items']:
                self.items.insert('', 'end', values=(item['source_message_id'], item['destination_message_id'] or '—',
                    ITEM_LABELS.get(item['status'], 'Pendente'), item['error'] or ''))
            self.previous.configure(state='normal' if offset else 'disabled')
            count = result['errors'] if self.only_errors.get() else result['total']
            self.next.configure(state='normal' if offset + len(result['items']) < count else 'disabled')
            self.detail_panel.pack(fill='x')

        self.window.dispatch(self.jobs.detail(job['id'], offset=offset, limit=100, only_errors=self.only_errors.get()), complete)

    def resume(self):
        job = self.selected_job()
        if not job or self.resume_button.instate(['disabled']):
            return
        if not messagebox.askyesno('Continuar operação', f"Continuar o envio pendente de {job['source_name']} "
                                   f"para {job['destination_name']}?", parent=self.window.root, default='no'):
            return
        if job['status'] == 'pending':
            self.run(job['id'])
        else:
            self.window.dispatch(self.jobs.resume(job['id']), lambda _: self.run(job['id']))

    def repeat(self):
        job = self.selected_job()
        if not job or self.repeat_button.instate(['disabled']):
            return
        options = _options_text(job['hide_author'], job['preserve_captions'], job['preserve_albums'])
        if messagebox.askyesno('Repetir operação', f"{job['source_name']} → {job['destination_name']}\n"
                               f"{job['total']} mensagens na operação original\n{options}\n\n"
                               "Criar um novo envio? As mensagens já enviadas poderão aparecer novamente.",
                               parent=self.window.root, default='no'):
            self.window.dispatch(self.jobs.repeat(job['id'], confirmed=True), self.run)
