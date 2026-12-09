import os
import tkinter as tk
import unittest
from tkinter import ttk
from unittest.mock import AsyncMock, Mock, patch
from local_app.explorer import Page, Source, list_sources
from local_app.media_operations_ui import ForwardTab
from test_explorer import Telegram, group

@unittest.skipUnless(os.name == 'nt' or os.environ.get('DISPLAY'), 'Requires display')
class CloneSelectionTests(unittest.TestCase):
    def setUp(self):
        self.root = tk.Tk()
        self.root.withdraw()
        self.addCleanup(self.root.destroy)
        window = Mock(root=self.root, busy=False, closing=False)
        with patch('local_app.media_operations_ui.ForwardJobs'):
            self.tab = ForwardTab(window, ttk.Frame(self.root), Mock(), clone_only=True)

    def test_protected_origin_and_destination_are_visible_and_selectable(self):
        origin = Source(-10, 'Origem protegida', None, 'channel', True, False)
        dest = Source(-20, 'Destino protegido', None, 'group', True, False)
        for picker, item in [(self.tab.source_picker, origin), (self.tab.destination_picker, dest)]:
            picker.load_sources(Page((item,)), reset=True)
            self.assertEqual(len(picker.source_choices), 1)
            picker.value.set(next(iter(picker.source_choices)))
            picker.select_source()
            self.assertEqual(picker.source, item)
        self.assertIn('proteção', self.tab.selection_info.get())
        self.assertTrue(self.tab.send_button.instate(['disabled']))
        self.tab.source_picker.load_sources(Page((Source(-10,'Origem protegida',None,'channel',False,False),)), reset=True)
        self.assertFalse(self.tab.send_button.instate(['disabled']))

class FullListTests(unittest.IsolatedAsyncioTestCase):
    async def test_all_eligible_destinations_loaded_in_one_read(self):
        tg = Telegram(group(1,creator=True))
        tg.dialogs = [group(i, creator=True, noforwards=i%2==0) for i in range(1,151)] + [group(151)]
        page = await list_sources(tg, destination_only=True, all_pages=True)
        self.assertEqual(len(page.items),150)
        self.assertEqual(sum(item.protected for item in page.items),75)
        self.assertIsNone(page.next_offset)
