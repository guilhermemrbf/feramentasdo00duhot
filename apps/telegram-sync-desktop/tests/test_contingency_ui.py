import asyncio
import os
import tkinter as tk
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from tkinter import ttk

from local_app.media_operations_ui import ForwardTab


@unittest.skipUnless(os.name == 'nt' or os.environ.get('DISPLAY'), 'Requires a display')
class ForwardInterfaceTests(unittest.TestCase):
    def setUp(self):
        self.root = tk.Tk()
        self.root.withdraw()
        self.window = Mock(root=self.root, busy=False, closing=False)
        self.operations = Mock()
        jobs = patch("local_app.media_operations_ui.ForwardJobs")
        jobs.start()
        self.addCleanup(jobs.stop)
        self.tab = ForwardTab(self.window, ttk.Frame(self.root), self.operations)
        self.tab.change_source(SimpleNamespace(peer_id=-10, title='Principal', forum=False), None)
        self.tab.change_destination(SimpleNamespace(peer_id=-20, title='Reserva', forum=False), None)

    def tearDown(self):
        self.root.destroy()

    def test_inclusive_range_and_confirmation(self):
        tab = self.tab
        tab.mode.set('range')
        tab.first.set('1000')
        tab.last.set('1500')
        self.assertFalse(tab.send_button.instate(['disabled']))
        tab.jobs.create = AsyncMock()
        self.window.dispatch.side_effect = lambda coro, callback: coro.close()
        with patch('local_app.media_operations_ui.messagebox.askyesno', return_value=False):
            tab.confirm()
        tab.jobs.create.assert_not_called()
        with patch('local_app.media_operations_ui.messagebox.askyesno', return_value=True) as confirm:
            tab.confirm()
        self.assertIn('1000', confirm.call_args.args[1])
        self.assertIn('1500', confirm.call_args.args[1])
        tab.jobs.create.assert_called_once_with(-10, None, -20, None, None, first_id=1000,
            last_id=1500, hide_author=True, preserve_captions=True, preserve_albums=True,
            confirmed=True, source_name='Principal', destination_name='Reserva')
        tab.first.set('1501')
        self.assertTrue(tab.send_button.instate(['disabled']))
        tab.first.set('1000')
        tab.change_destination(tab.source, None)
        self.assertTrue(tab.send_button.instate(['disabled']))

    def test_bulk_selection_preserves_options_and_excludes_old_source(self):
        tab = self.tab
        for i in range(1, 151):
            tab.tree.insert('', 'end', iid=str(i))
        tab.select_all.invoke()
        self.root.update()
        self.assertEqual(len(tab.tree.selection()), 150)
        self.assertFalse(tab.send_button.instate(['disabled']))
        tab.author.set(False)
        self.assertTrue(tab.captions.get())
        self.assertTrue(tab.caption_check.instate(['disabled']))
        tab.change_source(tab.destination, None)
        self.assertFalse(tab.tree.get_children())
        self.assertTrue(tab.send_button.instate(['disabled']))
    def test_completed_job_shows_progress_history_and_filtered_failures(self):
        t = self.tab
        stamp = '2026-11-29T12:00:00+00:00'
        job = dict(id=3, status='partial', total=2, processed=2, success=1, errors=1,
                   created_at=stamp, completed_at=stamp, started_at=stamp, discovered=1,
                   source_name='Principal', destination_name='Reserva', hide_author=True,
                   preserve_captions=True, preserve_albums=True)
        item = dict(source_message_id=10, destination_message_id=None, status='uncertain',
                    error='Confira o destino.')
        result = dict(job, items=[item])
        t.jobs.run = AsyncMock()
        t.jobs.detail = AsyncMock(return_value=result)
        t.jobs.history = AsyncMock(return_value=[job])
        self.window.dispatch.side_effect = lambda coro, callback: callback(asyncio.run(coro))
        t.run(3)
        self.root.update()
        self.assertIn('Concluída com falhas', t.progress_text.get())
        self.assertIn('1 enviadas', t.progress_text.get())
        self.assertEqual(t.progress['value'], 100)
        self.assertEqual(t.selected_job(), job)
        t.only_errors.set(True)
        t.details()
        t.jobs.detail.assert_awaited_with(3, offset=0, limit=100, only_errors=True)
        self.assertIn('Confira o destino.', t.items.item(t.items.get_children()[0], 'values'))
        self.assertFalse(t.repeat_button.instate(['disabled']))
        self.assertTrue(t.next.instate(['disabled']))
