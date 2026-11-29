import base64
import os
import unittest
from local_app.secrets import protect,unprotect
@unittest.skipUnless(os.name=='nt','DPAPI requires Windows')
class WindowsTests(unittest.TestCase):
    def test_round_trip(self):
        value='unique-secret-session';encrypted=protect(value)
        self.assertNotIn(value,encrypted);self.assertEqual(unprotect(encrypted),value)
    def test_tampering(self):
        from local_app.domain import UserError
        payload = bytearray(base64.b64decode(protect('session')[6:]))
        payload[len(payload) // 2] ^= 1
        tampered = 'dpapi:' + base64.b64encode(payload).decode('ascii')
        with self.assertRaises(UserError):
            unprotect(tampered)
