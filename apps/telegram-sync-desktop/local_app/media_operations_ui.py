"""Windows views for Telegram downloads and manual forwarding."""

import tkinter as tk
from tkinter import filedialog, messagebox, ttk

from .design import card, heading, table
from .explorer_ui import SourcePicker
from .media_operations import FOLDERS, MAX_FORWARD, different_destination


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


class ForwardTab:
    def __init__(self, window, parent, operations):
        self.window = window
        self.operations = operations
        self.source = self.source_topic = self.destination = self.destination_topic = None
        self.cursor = None
        self.frame = ttk.Frame(parent)
        heading(self.frame, 'TELEGRAM', 'Encaminhar mensagens',
                'Escolha mensagens de um espaço que você administra e confirme um único envio ao destino.')
        choices = card(self.frame, 'Origem e destino')
        ttk.Label(choices, text='Origem', style='CardHeading.TLabel').pack(anchor='w')
        self.source_picker = SourcePicker(window, choices, self.change_source)
        self.source_picker.frame.pack(fill='x')
        ttk.Label(choices, text='Destino', style='CardHeading.TLabel').pack(anchor='w', pady=(12, 0))
        self.destination_picker = SourcePicker(window, choices, self.change_destination, include_protected=True)
        self.destination_picker.frame.pack(fill='x')
        messages = card(self.frame, 'Selecione até 100 mensagens', 'Confira a origem e o conteúdo da seleção antes de enviar.')
        actions = ttk.Frame(messages, style='Card.TFrame')
        actions.pack(fill='x')
        self.preview_button = ttk.Button(actions, text='Carregar mensagens', command=self.preview)
        self.preview_button.pack(side='left')
        self.more_button = ttk.Button(actions, text='Carregar anteriores', command=lambda: self.preview(True))
        self.more_button.pack(side='left', padx=8)
        self.tree = table(messages, (
            ('date', 'Data', 120), ('kind', 'Tipo', 100), ('text', 'Trecho da mensagem', 460),
        ), height=8)
        self.tree.configure(selectmode='extended')
        self.tree.bind('<<TreeviewSelect>>', lambda _: self.update_buttons())
        self.author = tk.BooleanVar(value=False)
        ttk.Checkbutton(messages, text='Ocultar o autor no destino', variable=self.author).pack(anchor='w', pady=(8, 2))
        self.send_button = ttk.Button(messages, text='Revisar encaminhamento', style='Primary.TButton', command=self.confirm)
        self.send_button.pack(anchor='w', pady=(6, 0))
        self.outcome = tk.StringVar(value='Nenhuma mensagem carregada.')
        ttk.Label(messages, textvariable=self.outcome, wraplength=800, style='CardMuted.TLabel').pack(anchor='w', pady=(8, 0))
        self.update_buttons()

    def change_source(self, source, topic):
        self.source, self.source_topic = source, topic
        self.cursor = None
        if hasattr(self, 'tree'):
            self.tree.delete(*self.tree.get_children())
            self.outcome.set('Carregue as mensagens da nova origem.')
            self.update_buttons()

    def change_destination(self, source, topic):
        self.destination, self.destination_topic = source, topic
        if hasattr(self, 'tree'):
            self.update_buttons()

    def clear(self):
        self.source_picker.clear()
        self.destination_picker.clear()
        self.author.set(False)
        self.outcome.set('Nenhuma mensagem carregada.')

    def update_buttons(self):
        ready = not self.window.busy and self.source is not None
        self.preview_button.configure(state='normal' if ready else 'disabled')
        self.more_button.configure(state='normal' if ready and self.cursor else 'disabled')
        count = len(self.tree.selection())
        enabled = ready and self.has_destination() and 0 < count <= MAX_FORWARD
        self.send_button.configure(state='normal' if enabled else 'disabled')
        self.send_button.configure(text=f'Revisar {count} selecionadas' if count else 'Revisar encaminhamento')

    def preview(self, more=False):
        if self.window.busy or self.source is None or more and not self.cursor:
            return
        if not more:
            self.cursor = None
            self.tree.delete(*self.tree.get_children())
        original = (self.source, self.source_topic)

        def complete(result):
            if original != (self.source, self.source_topic):
                return
            rows, self.cursor = result
            for item in rows:
                if not self.tree.exists(str(item.id)):
                    self.tree.insert('', 'end', iid=str(item.id), values=(item.date, item.kind, item.text))
            count = len(self.tree.get_children())
            self.outcome.set(f'{count} mensagens disponíveis. Mensagens protegidas não aparecem nesta lista.')
            self.update_buttons()

        self.window.dispatch(self.operations.preview(
            self.source.peer_id, self.source_topic.id if self.source_topic else None, self.cursor or 0,
        ), complete)

    def has_destination(self):
        if not self.source or not self.destination or self.destination.forum and not self.destination_topic:
            return False
        return different_destination(
            self.source.peer_id, self.source_topic.id if self.source_topic else None,
            self.destination.peer_id, self.destination_topic.id if self.destination_topic else None,
        )

    def confirm(self):
        if self.window.busy or not self.has_destination():
            return
        messages = [int(value) for value in self.tree.selection()]
        if not 0 < len(messages) <= MAX_FORWARD:
            return
        origin = self.source.title
        if self.source_topic:
            origin += f' › {self.source_topic.title}'
        target = self.destination.title
        if self.destination_topic:
            target += f' › {self.destination_topic.title}'
        hide_author = self.author.get()
        attribution = 'Autor oculto no destino.' if hide_author else 'Autor mantido no destino.'
        if not messagebox.askyesno(
            'Confirmar encaminhamento',
            f'Encaminhar {len(messages)} mensagem(ns) de {origin} para {target}?\n\n{attribution}',
            parent=self.window.root, default='no',
        ):
            return

        def complete(status):
            if status == 'sent':
                self.outcome.set(f'Encaminhamento de {len(messages)} mensagem(ns) confirmado pelo Telegram.')
                self.tree.selection_remove(*self.tree.selection())
            else:
                self.outcome.set('O resultado ainda é incerto. Confira o destino no Telegram antes de selecionar outro lote.')

        self.window.dispatch(self.operations.forward(
            self.source.peer_id, self.source_topic.id if self.source_topic else None,
            self.destination.peer_id, self.destination_topic.id if self.destination_topic else None,
            messages, hide_author=hide_author, confirmed=True,
        ), complete)
