import tkinter as tk
from tkinter import ttk, messagebox

from .design import card, table, text_box
from .domain import UserError


STATES = {
    'active': 'Ativa', 'paused': 'Pausada', 'attention': 'Requer conferência', 'stopped': 'Encerrada',
}


def parse_rules(text):
    rules = {}
    for line in text.splitlines():
        if not line.strip():
            continue
        source, separator, destination = line.partition(' → ')
        source, destination = source.strip(), destination.strip()
        if not separator or source in rules:
            raise UserError('Use um par de links por linha, separado por “ → ”. Não repita o link original.')
        rules[source] = destination
    return rules


class AutomationTab:
    def __init__(self, window, parent):
        from .explorer_ui import SourcePicker

        self.window = window
        self.automation = window.runtime.engine.channel_automation
        self.frame = ttk.Frame(parent)
        self.summary = tk.StringVar(value='Selecione uma automação para acompanhar.')
        setup = card(
            self.frame, 'Automação de canal',
            'Copie novas publicações de uma origem acessível para um destino onde sua conta pode publicar. '
            'A automação funciona enquanto o Telegram Sync estiver aberto.'
        )
        selectors = ttk.Frame(setup, style='Card.TFrame')
        selectors.pack(fill='x')
        for column in (0, 1):
            selectors.columnconfigure(column, weight=1, uniform='peers')
        self.source = self._picker(SourcePicker, selectors, 'Origem', 0)
        self.destination = self._picker(SourcePicker, selectors, 'Destino', 1, include_protected=True)
        copy_settings = card(setup, 'Trocar links ao copiar', 'Opcional. Use um par HTTPS por linha, por exemplo https://antes.exemplo/ → https://depois.exemplo/.')
        self.rules = text_box(copy_settings, height=3)
        self.confirmed = tk.BooleanVar(value=False)
        ttk.Checkbutton(
            setup, text='Confirmo que posso copiar o conteúdo da origem e publicar no destino.',
            variable=self.confirmed
        ).pack(anchor='w', pady=(8, 4))
        self.start_button = ttk.Button(setup, text='Ativar automação', style='Primary.TButton', command=self.start)
        self.start_button.pack(anchor='w')

        history = card(self.frame, 'Automações salvas')
        self.tree = table(history, [
            ('source', 'Origem', 175), ('destination', 'Destino', 175), ('state', 'Situação', 120),
            ('copied', 'Copiadas', 70), ('edited', 'Edições', 70), ('skipped', 'Ignoradas', 70),
        ], height=5)
        self.tree.configure(selectmode='browse')
        self.tree.bind('<<TreeviewSelect>>', lambda _: self.update_buttons())
        row = ttk.Frame(history, style='Card.TFrame')
        row.pack(fill='x', pady=(8, 0))
        self.controls = {}
        for action, text in [('pause', 'Pausar'), ('resume', 'Retomar'), ('stop', 'Encerrar')]:
            button = ttk.Button(row, text=text, command=lambda key=action: self.control(key))
            button.pack(side='left', padx=(0, 6))
            self.controls[action] = button
        ttk.Label(history, textvariable=self.summary, style='CardMuted.TLabel', wraplength=850).pack(
            anchor='w', pady=(8, 0)
        )
        self.rows = {}
        self.confirmed.trace_add('write', lambda *_: self.update_buttons())
        self.refresh()

    def _picker(self, source_picker, parent, label, column, *, include_protected=False):
        block = ttk.Frame(parent, style='Card.TFrame')
        block.grid(row=0, column=column, sticky='nsew', padx=(0 if column == 0 else 8, 0))
        ttk.Label(block, text=label, style='CardHeading.TLabel').pack(anchor='w', pady=(0, 4))
        picker = source_picker(window=self.window, parent=block, on_change=lambda *_: self.update_buttons(),
                               include_protected=include_protected, destination_only=include_protected, include_topics=True)
        picker.frame.pack(fill='x')
        return picker

    def update_buttons(self):
        if not hasattr(self, 'controls'):
            return
        can_start = (
            not self.window.busy and self.confirmed.get() and self.source.source and self.destination.source
            and self.source.source.peer_id != self.destination.source.peer_id
            and (not self.destination.topic or not (self.destination.topic.closed or self.destination.topic.hidden))
        )
        self.start_button.configure(state='normal' if can_start else 'disabled')
        selection = self.tree.selection()
        chosen = self.rows.get(selection[0]) if selection else None
        status = chosen['state'] if chosen else None
        states = {'pause': status == 'active', 'resume': status == 'paused',
                  'stop': status not in (None, 'stopped')}
        for action, button in self.controls.items():
            button.configure(state='normal' if states[action] and not self.window.busy else 'disabled')
        self.summary.set(
            chosen['note'] or STATES.get(status, status) if chosen else 'Selecione uma automação para acompanhar.'
        )

    def refresh(self):
        updated = {str(row['id']): row for row in self.automation.db.rows()}
        if updated != self.rows:
            for key, row in updated.items():
                values = (
                    row['source_title'], row['destination_title'], STATES.get(row['state'], row['state']),
                    row['copied'], row['edited'], row['skipped'],
                )
                if self.tree.exists(key):
                    self.tree.item(key, values=values)
                else:
                    self.tree.insert('', 0, iid=key, values=values)
            self.rows = updated
        self.update_buttons()

    def clear(self):
        self.source.clear()
        self.destination.clear()
        self.rules.delete('1.0', tk.END)
        self.confirmed.set(False)
        self.tree.selection_remove(self.tree.selection())
        self.refresh()

    def start(self):
        source, destination = self.source.source, self.destination.source
        if not source or not destination or not self.confirmed.get():
            return
        try:
            rules = parse_rules(self.rules.get('1.0', 'end-1c'))
        except UserError as reason:
            self.window.notify(str(reason), error=True)
            return
        source_topic, destination_topic = self.source.topic, self.destination.topic

        def complete(row):
            self.confirmed.set(False)
            self.refresh()
            self.tree.selection_set(str(row['id']))
            self.window.notify('Automação ativada para as próximas publicações.')

        self.window.dispatch(self.automation.create(
            source.peer_id, destination.peer_id, rules, True,
            source_topic.id if source_topic else None, destination_topic.id if destination_topic else None,
        ), complete)

    def control(self, action):
        selection = self.tree.selection()
        if not selection:
            return
        if action == 'stop' and not messagebox.askyesno(
            'Encerrar automação', 'Encerrar as próximas cópias? As publicações já enviadas permanecem no destino.',
            parent=self.window.root
        ):
            return
        self.window.dispatch(self.automation.control(int(selection[0]), action), lambda _: self.refresh())
