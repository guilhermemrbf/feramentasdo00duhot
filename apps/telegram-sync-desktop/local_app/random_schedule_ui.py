"""Desktop controls for the opt-in periodic publication scheduler."""
import asyncio
import tkinter as tk
import time
from datetime import datetime
from tkinter import ttk, messagebox
from .design import card, heading
from .engine import safe_error

class RandomScheduleTab:
    def __init__(self,window,parent):
        self.window=window
        self.scheduler=window.runtime.engine.random_scheduler
        self.frame=ttk.Frame(parent,padding=10)
        self.sources={}
        self.future=None
        heading(self.frame,'Automação','Publicações aleatórias','Escolha canais próprios, um intervalo e os tipos de post. O aplicativo deve permanecer aberto.')
        form=card(self.frame,'Nova automação','Cada publicação é sorteada sem repetição no destino. Álbuns são tratados como uma publicação.')
        self.load_button=ttk.Button(form,text='Carregar canais e grupos',command=self.load)
        self.load_button.pack(anchor='w',pady=5)
        self.origin=tk.StringVar();self.destination=tk.StringVar()
        for label,var in [('Origem',self.origin),('Destino',self.destination)]:
            row=ttk.Frame(form,style='Card.TFrame');row.pack(fill='x',pady=3)
            ttk.Label(row,text=label,width=12,style='Card.TLabel').pack(side='left')
            combo=ttk.Combobox(row,textvariable=var,state='readonly');combo.pack(side='left',fill='x',expand=True)
            if label=='Origem':self.origin_combo=combo
            else:self.destination_combo=combo
        self.interval=tk.StringVar(value='30')
        self.interval_choices=('15','30','60','120','240','1440')
        row=ttk.Frame(form,style='Card.TFrame');row.pack(fill='x',pady=3)
        ttk.Label(row,text='Intervalo (min)',style='Card.TLabel').pack(side='left',padx=(0,10))
        ttk.Combobox(row,textvariable=self.interval,values=self.interval_choices,state='readonly',width=10).pack(side='left')
        self.both=tk.BooleanVar(value=False)
        self.avoid=tk.BooleanVar(value=False)
        self.authorized=tk.BooleanVar(value=False)
        ttk.Checkbutton(form,text='Alternar nos dois sentidos',variable=self.both).pack(anchor='w')
        ttk.Checkbutton(form,text='Ignorar posts semelhantes já existentes no destino',variable=self.avoid).pack(anchor='w')
        self.kinds={}
        row=ttk.Frame(form,style='Card.TFrame');row.pack(fill='x')
        for key,label in [('photo','Fotos'),('video','Vídeos'),('album','Álbuns'),('text','Textos')]:
            var=tk.BooleanVar(value=True);self.kinds[key]=var
            ttk.Checkbutton(row,text=label,variable=var).pack(side='left')
        ttk.Checkbutton(form,text='Confirmo que administro os espaços e tenho autorização para republicar.',variable=self.authorized).pack(anchor='w')
        self.create_button=ttk.Button(form,text='Ativar automação',style='Primary.TButton',command=self.create)
        self.create_button.pack(anchor='w',pady=6)
        history=card(self.frame,'Minhas automações','Envios incertos exigem conferência; não são repetidos. Ao reabrir o aplicativo, retome manualmente.')
        self.tree=ttk.Treeview(history,columns=('route','interval','state','sent','next'),show='headings',height=6,selectmode='browse')
        for key,label,width in [('route','Origem / destino',290),('interval','Minutos',70),('state','Estado',105),('sent','Enviados',75),('next','Próxima execução',160)]:
            self.tree.heading(key,text=label);self.tree.column(key,width=width,stretch=key=='route')
        self.tree.pack(fill='x')
        self.tree.bind('<<TreeviewSelect>>',lambda _:self.update_buttons())
        actions=ttk.Frame(history,style='Card.TFrame');actions.pack(fill='x',pady=4)
        self.controls={}
        for action,label in [('pause','Pausar'),('resume','Retomar'),('stop','Encerrar')]:
            b=ttk.Button(actions,text=label,command=lambda a=action:self.control(a));b.pack(side='left',padx=(0,6));self.controls[action]=b
        self.note=tk.StringVar()
        ttk.Label(history,textvariable=self.note,style='CardMuted.TLabel',wraplength=750).pack(anchor='w',pady=4)
        self.refresh()
    def load(self):
        self.window.dispatch(self.scheduler.sources(),self.loaded)
    def loaded(self,sources):
        self.sources={f'{s.title} [{s.peer_id}]':s for s in sources}
        values=tuple(self.sources)
        for combo,var in [(self.origin_combo,self.origin),(self.destination_combo,self.destination)]:
            combo.configure(values=values);var.set('')
        self.authorized.set(False)
    def clear(self):
        self.loaded([])
    def create(self):
        a=self.sources.get(self.origin.get());b=self.sources.get(self.destination.get())
        kinds=tuple(k for k,v in self.kinds.items() if v.get())
        if not a or not b or a.peer_id==b.peer_id or not kinds or not self.authorized.get():
            self.window.notify('Selecione espaços diferentes, tipos de publicação e confirme a autorização.');return
        if a.protected or (self.both.get() and b.protected):
            self.window.notify('A origem tem proteção de conteúdo do Telegram.');return
        if not messagebox.askyesno('Ativar automação',f'Publicar entre {a.title} e {b.title} a cada {self.interval.get()} minutos? A primeira execução ocorrerá após o intervalo.',parent=self.window.root):return
        self.window.dispatch(self.scheduler.create(a.peer_id,b.peer_id,int(self.interval.get()),self.both.get(),self.avoid.get(),kinds,True),lambda _:self.refresh())
    def selected(self):
        sel=self.tree.selection()
        return self.scheduler.db.row(int(sel[0])) if sel else None
    def control(self,action):
        r=self.selected()
        if not r:return
        if action in ('pause','stop'):
            try:self.scheduler.db.control(r['id'],action,time.time());self.refresh()
            except Exception as error:self.window.notify(safe_error(error))
        else:
            self.window.dispatch(self.scheduler.control(r['id'],action),lambda _:self.refresh())
    def refresh(self):
        selected=self.tree.selection()
        rows=self.scheduler.db.rows()
        for item in self.tree.get_children():self.tree.delete(item)
        for row in rows:
            route=row['source_title']+(' ↔ ' if row['bidirectional'] else ' → ')+row['destination_title']
            state={'active':'Ativa','paused':'Pausada','attention':'Revisão','stopped':'Encerrada'}.get(row['state'],row['state'])
            nxt=datetime.fromtimestamp(row['next_run']).strftime('%d/%m %H:%M') if row['state']=='active' else '—'
            self.tree.insert('','end',iid=str(row['id']),values=(route,row['minutes'],state,row['sent'],nxt))
        if selected and self.tree.exists(selected[0]):self.tree.selection_set(selected[0])
        self.update_buttons()
    def update_buttons(self):
        busy=self.window.busy
        self.load_button.configure(state='disabled' if busy else 'normal')
        self.create_button.configure(state='disabled' if busy else 'normal')
        row=self.selected()
        state=row['state'] if row else ''
        self.note.set(row['note'] if row else 'Selecione uma automação para consultar o resultado.')
        for a,b in self.controls.items():
            enabled=(a=='pause' and state=='active') or (a=='stop' and state in ('active','paused')) or (a=='resume' and state=='paused' and not busy)
            b.configure(state='normal' if enabled else 'disabled')
    def tick(self):
        if self.future is not None:
            if not self.future.done():return
            try:self.future.result()
            except Exception as error:self.window.notify(safe_error(error))
            self.future=None
        if self.window.busy or self.window.closing:return
        if any(r['state']=='active' and r['next_run']<=time.time() for r in self.scheduler.db.rows()):
            self.future=asyncio.run_coroutine_threadsafe(self.scheduler.tick(),self.window.runtime.loop)