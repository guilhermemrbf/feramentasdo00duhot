import base64
import tkinter as tk
import unicodedata
from tkinter import ttk

from .design import card, table
from .explorer import list_recent_media, list_sources, list_topics, preview_thumbnail


def _searchable(value):
    return ''.join(ch for ch in unicodedata.normalize('NFKD', value.casefold())
                   if not unicodedata.combining(ch))


def _source_label(source):
    title = source.title.replace('\n', ' ').strip()
    handle = f' · @{source.username}' if source.username else ''
    kind = 'Canal' if source.kind == 'channel' else 'Grupo'
    protection = ' · Protegido' if source.protected else ''
    return f'{title}{handle} · {kind}{protection} · {source.peer_id}'


def _topic_label(topic):
    suffix = ' · Oculto' if topic.hidden else ' · Fechado' if topic.closed else ''
    return f'{topic.title} · #{topic.id}{suffix}'


class SourcePicker:
    """Shared desktop selector. The selected peer/topic, not its display text, is the operation input."""

    def __init__(self, window, parent, on_change, include_protected=False, include_topics=True, destination_only=False, all_pages=False):
        self.window = window
        self.engine = window.runtime.engine
        self.on_change = on_change
        self.include_protected = include_protected
        self.destination_only = destination_only
        self.all_pages = all_pages
        self.include_topics = include_topics
        self.source = None
        self.topic = None
        self.sources = {}
        self.topics = {}
        self.topic_choices = {}
        self.source_choices = {}
        self.source_offset = None
        self.topic_offset = None
        self.active_topic_search = ''

        self.frame = ttk.Frame(parent, style='Card.TFrame')
        bar = ttk.Frame(self.frame, style='Card.TFrame')
        bar.pack(fill='x', pady=(0, 5))
        ttk.Label(bar, text='Grupo ou canal', style='Card.TLabel').pack(side='left')
        self.load_button = ttk.Button(bar, text='Carregar minha lista', style='Quiet.TButton', command=self.refresh)
        self.load_button.pack(side='right')
        self.more_button = ttk.Button(bar, text='Mais grupos e canais', style='Quiet.TButton',
                                      command=self.more)
        self.search = tk.StringVar()
        self.value = tk.StringVar()
        ttk.Label(self.frame, text='Buscar pelo nome ou @usuário', style='CardMuted.TLabel').pack(anchor='w')
        ttk.Entry(self.frame, textvariable=self.search).pack(fill='x', pady=(3, 5))
        self.choice = ttk.Combobox(self.frame, textvariable=self.value, state='readonly')
        self.choice.pack(fill='x')
        self.choice.bind('<<ComboboxSelected>>', self.select_source)
        self.search.trace_add('write', lambda *_: self.render_sources())
        self.source_status = tk.StringVar(value='Carregue a lista da conta conectada ao Telegram.')
        ttk.Label(self.frame, textvariable=self.source_status, style='CardMuted.TLabel', wraplength=580).pack(
            anchor='w', pady=(4, 0))

        self.topic_panel = ttk.Frame(self.frame, style='Card.TFrame')
        self.topic_search = tk.StringVar()
        self.topic_value = tk.StringVar()
        ttk.Label(self.topic_panel, text='Tópico do grupo', style='Card.TLabel').pack(anchor='w')
        topic_bar = ttk.Frame(self.topic_panel, style='Card.TFrame')
        topic_bar.pack(fill='x', pady=(4, 5))
        ttk.Label(topic_bar, text='Buscar tópico', style='CardMuted.TLabel').pack(side='left')
        topic_search_input = ttk.Entry(topic_bar, textvariable=self.topic_search)
        topic_search_input.pack(side='left', fill='x', expand=True, padx=5)
        topic_search_input.bind('<Return>', lambda _event: self.refresh_topics())
        ttk.Button(topic_bar, text='Buscar', style='Quiet.TButton',
                   command=self.refresh_topics).pack(side='left')
        self.more_topics = ttk.Button(topic_bar, text='Mais tópicos', style='Quiet.TButton',
                                      command=self.load_more_topics)
        self.topic_choice = ttk.Combobox(self.topic_panel, textvariable=self.topic_value, state='readonly')
        self.topic_choice.pack(fill='x')
        self.topic_choice.bind('<<ComboboxSelected>>', self.select_topic)
        self.topic_status = tk.StringVar()
        ttk.Label(self.topic_panel, textvariable=self.topic_status, style='CardMuted.TLabel', wraplength=580).pack(
            anchor='w', pady=(4, 0))

    async def _read(self, operation, *args, **kwargs):
        async with self.engine.lock:
            return await operation(await self.engine.connected(), *args, **kwargs)

    def refresh(self):
        self.window.dispatch(self._read(list_sources, destination_only=self.destination_only, all_pages=self.all_pages), lambda page: self.load_sources(page, reset=True))

    def more(self):
        if self.source_offset is not None:
            self.window.dispatch(self._read(list_sources, offset=self.source_offset, destination_only=self.destination_only), self.load_sources)

    def clear(self):
        self.sources.clear()
        self.source = None
        self.source_offset = None
        self.value.set('')
        self.search.set('')
        self.reset_topics()
        self.more_button.pack_forget()
        self.source_status.set('Carregue a lista da conta conectada ao Telegram.')
        self.on_change(None, None)

    def load_sources(self, page, reset=False):
        if reset:
            self.sources.clear()
        self.sources.update((source.peer_id, source) for source in page.items)
        self.source_offset = page.next_offset
        if self.source_offset is None:
            self.more_button.pack_forget()
        else:
            self.more_button.pack(side='right', padx=(0, 6))
        if reset and self.source:
            refreshed = self.sources.get(self.source.peer_id)
            if not refreshed:
                self.source = None
                self.value.set('')
                self.reset_topics()
                self.on_change(None, None)
            elif refreshed != self.source:
                self.source = refreshed
                self.value.set(_source_label(refreshed))
                self.reset_topics()
                if refreshed.forum and self.include_topics:
                    self.topic_panel.pack(fill='x', pady=(12, 0))
                    self.topic_status.set('Busque ou carregue os tópicos do grupo.')
                self.on_change(refreshed, None)
        self.render_sources()

    def render_sources(self):
        term = _searchable(self.search.get().strip())
        self.source_choices = {
            _source_label(source): source
            for source in self.sources.values()
            if (self.include_protected or not source.protected)
            and term in _searchable(_source_label(source))
        }
        self.choice.configure(values=list(self.source_choices))
        if self.source:
            self.source_status.set(_source_label(self.source))
        elif self.source_choices:
            self.source_status.set('Abra a lista e escolha uma origem.')
        elif self.sources and term:
            self.source_status.set('Nenhum resultado entre os grupos e canais carregados.')
        elif self.sources:
            self.source_status.set('Nenhuma origem disponível para esta operação.')
        else:
            self.source_status.set('Carregue sua lista para ver os grupos e canais disponíveis.')

    def select_source(self, _event=None):
        self.source = self.source_choices.get(self.value.get())
        self.reset_topics()
        self.render_sources()
        self.on_change(self.source, self.topic)
        if self.source and self.source.forum and self.include_topics:
            self.topic_panel.pack(fill='x', pady=(12, 0))
            self.refresh_topics()

    def reset_topics(self):
        self.topic_panel.pack_forget()
        self.topics.clear()
        self.topic_choices.clear()
        self.topic = None
        self.topic_offset = None
        self.topic_search.set('')
        self.topic_value.set('')
        self.topic_choice.configure(values=[])
        self.more_topics.pack_forget()

    def refresh_topics(self):
        if not self.source or not self.source.forum:
            return
        peer, query = self.source.peer_id, self.topic_search.get().strip()
        self.window.dispatch(self._read(list_topics, peer, search=query),
                             lambda page: self.load_topics(page, peer, query, reset=True))

    def load_more_topics(self):
        if self.source and self.topic_offset is not None:
            peer, query = self.source.peer_id, self.active_topic_search
            self.window.dispatch(self._read(list_topics, peer, offset=self.topic_offset, search=query),
                                 lambda page: self.load_topics(page, peer, query))

    def load_topics(self, page, peer, query, reset=False):
        if not self.source or self.source.peer_id != peer:
            return
        if reset:
            self.topics.clear()
            self.active_topic_search = query
        self.topics.update((topic.id, topic) for topic in page.items)
        self.topic_offset = page.next_offset
        self.topic_choices = {_topic_label(topic): topic for topic in self.topics.values()
                              if not self.destination_only or not (topic.closed or topic.hidden)}
        self.topic_choice.configure(values=['Todos os tópicos', *self.topic_choices])
        self.topic_value.set(_topic_label(self.topic) if self.topic else 'Todos os tópicos')
        self.topic_status.set('Escolha um tópico na lista.' if self.topics else 'Nenhum tópico foi encontrado.')
        if self.topic_offset is None:
            self.more_topics.pack_forget()
        else:
            self.more_topics.pack(side='left', padx=(5, 0))

    def select_topic(self, _event=None):
        self.topic = self.topic_choices.get(self.topic_value.get())
        self.on_change(self.source, self.topic)


def _media_size(value):
    if value is None:
        return '—'
    if value < 1024:
        return f'{value} B'
    if value < 1024 ** 2:
        return f'{value / 1024:.1f} KB'.replace('.', ',')
    return f'{value / 1024 ** 2:.1f} MB'.replace('.', ',')


class ExplorerTab:
    def __init__(self, window, parent):
        self.window = window
        self.frame = ttk.Frame(parent)
        selectors = card(self.frame, 'Grupos, canais e tópicos')
        self.picker = SourcePicker(window, selectors, self.selection_changed, include_protected=True)
        self.picker.frame.pack(fill='x')
        preview = card(self.frame, 'Mídias recentes')
        self.preview_note = tk.StringVar()
        ttk.Label(preview, textvariable=self.preview_note, style='CardMuted.TLabel', wraplength=640).pack(anchor='w')
        self.media = table(preview, [('name', 'Arquivo', 230), ('kind', 'Tipo', 100),
                                     ('size', 'Tamanho', 70), ('date', 'Data', 130)], height=6)
        self.media.bind('<<TreeviewSelect>>', self.select_media)
        self.items = {}
        self.preview_image = None
        self.caption = tk.StringVar()
        self.image = ttk.Label(preview, style='Card.TLabel')
        ttk.Label(preview, textvariable=self.caption, style='CardMuted.TLabel', wraplength=640,
                  justify='left').pack(anchor='w', fill='x')
        self.image.pack(anchor='w', pady=(5, 0))
        actions = ttk.Frame(preview, style='Card.TFrame')
        actions.pack(fill='x')
        self.preview_button = ttk.Button(actions, text='Carregar mídias', command=self.load)
        self.preview_button.pack(side='left')
        self.thumbnail_button = ttk.Button(actions, text='Ver miniatura', style='Quiet.TButton',
                                           command=self.thumbnail, state='disabled')
        self.thumbnail_button.pack(side='left', padx=(6, 0))
        self.more_request = ttk.Button(actions, text='Mais mídias', style='Quiet.TButton', command=self.more)
        self.selection_changed(None, None)

    def refresh(self):
        self.picker.refresh()

    def clear(self):
        self.picker.clear()

    def selection_changed(self, source, topic):
        self.preview_offset = None
        self.items.clear()
        self.media.delete(*self.media.get_children())
        self.select_media()
        self.more_request.pack_forget()
        can_preview = source and not source.protected and (not source.forum or topic)
        self.preview_button.configure(state='normal' if can_preview else 'disabled')
        if source and source.protected:
            note = 'Conteúdo protegido pelo Telegram. A prévia dos arquivos está desativada.'
        elif source and source.forum and not topic:
            note = 'Escolha um tópico do grupo para ver suas mídias.'
        elif source:
            name = f'{source.title} · {topic.title}' if topic else source.title
            note = f'{name}. Carregue a lista para consultar os arquivos recentes.'
        else:
            note = 'Escolha um grupo ou canal para consultar os arquivos.'
        self.preview_note.set(note)

    def load(self):
        self._load(0)

    def more(self):
        if self.preview_offset:
            self._load(self.preview_offset)

    def _load(self, offset):
        source, topic = self.picker.source, self.picker.topic
        if not source or source.protected or (source.forum and not topic):
            return
        topic_id = topic.id if topic else None
        async def read():
            async with self.picker.engine.lock:
                tg = await self.picker.engine.connected()
                return await list_recent_media(tg, source.peer_id, topic_id, offset=offset)

        def loaded(page):
            if (source, topic) != (self.picker.source, self.picker.topic):
                return
            if offset == 0:
                self.items.clear()
                self.media.delete(*self.media.get_children())
                self.select_media()
            for item in page.items:
                iid = str(item.id)
                self.items[iid] = item
                if not self.media.exists(iid):
                    self.media.insert('', 'end', iid=iid, values=(
                        item.name, item.kind, _media_size(item.size), item.date.astimezone().strftime('%d/%m/%Y %H:%M'),
                    ))
            self.preview_offset = page.next_offset
            if self.preview_offset is None:
                self.more_request.pack_forget()
            else:
                self.more_request.pack(side='left', padx=(6, 0))
            count = len(self.media.get_children())
            name = f'{source.title} · {topic.title}' if topic else source.title
            self.preview_note.set(f'{name} · {count} arquivo(s) na lista.' if count
                                  else f'{name} · Nenhum arquivo elegível nesta página.')

        self.window.dispatch(read(), loaded)

    def select_media(self, _event=None):
        selection = self.media.selection()
        item = self.items.get(selection[0]) if selection else None
        self.caption.set(item.caption or 'Sem legenda.' if item else '')
        self.preview_image = None
        self.image.configure(image='', text='')
        self.thumbnail_button.configure(state='normal' if item else 'disabled')

    def thumbnail(self):
        source, topic = self.picker.source, self.picker.topic
        selection = self.media.selection()
        item = self.items.get(selection[0]) if selection else None
        if not source or not item or source.protected or (source.forum and not topic):
            return
        topic_id = topic.id if topic else None

        async def read():
            async with self.picker.engine.lock:
                tg = await self.picker.engine.connected()
                return await preview_thumbnail(tg, source.peer_id, topic_id, item.id)

        def loaded(png):
            if (source, topic) != (self.picker.source, self.picker.topic) or self.media.selection() != selection:
                return
            if png:
                self.preview_image = tk.PhotoImage(master=self.image, data=base64.b64encode(png))
                self.image.configure(image=self.preview_image, text='')
            else:
                self.image.configure(image='', text='O Telegram não disponibilizou uma miniatura para este arquivo.')

        self.window.dispatch(read(), loaded)
