"""Statement files that are made to do harm. They are read in a process of their own, with limits."""

import io
import threading
import zipfile
import zlib

import pytest

from app.core.errors import InvalidRequest, PasswordNeeded, TooManyAttempts
from app.services import statement_process, statement_reader
from tests import statement_files as files

pytestmark = pytest.mark.usefixtures("own_process")

THREE_GIGABYTES = 3000


def pdf_with(drawing: bytes) -> bytes:
    """One page that draws this, already compressed."""
    parts = [
        b"<</Type/Catalog/Pages 2 0 R>>",
        b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
        b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
        b"<</Length %d/Filter/FlateDecode>>\nstream\n%s\nendstream" % (len(drawing), drawing),
        b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    ]
    file, places = io.BytesIO(b"%PDF-1.4\n"), []
    file.seek(0, io.SEEK_END)
    for number, part in enumerate(parts, 1):
        places.append(file.tell())
        file.write(b"%d 0 obj\n%s\nendobj\n" % (number, part))
    table = file.tell()
    file.write(b"xref\n0 6\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % place for place in places))
    file.write(b"trailer<</Size 6/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % table)
    return file.getvalue()


def packed(text: bytes, times: int) -> bytes:
    packer = zlib.compressobj(9)
    return b"".join(packer.compress(text) for _ in range(times)) + packer.flush()


@pytest.mark.parametrize(
    ("content", "password"), [(files.hdfc(), None), (files.card(), None), (files.workbook("Asha1990"), "Asha1990")]
)
def test_it_reads_the_same_as_without(content, password):
    assert statement_process.read(1, content, password) == statement_reader.read(content, password)


def test_what_is_wrong_is_said_in_the_same_words():
    with pytest.raises(PasswordNeeded, match="Enter its password"):
        statement_process.read(1, files.hdfc("Asha1990"), None)
    with pytest.raises(PasswordNeeded, match="doesn't open"):
        statement_process.read(1, files.hdfc("Asha1990"), "wrong")
    with pytest.raises(InvalidRequest, match="scanned picture"):
        statement_process.read(1, files.scanned(), None)


def test_a_small_file_can_not_fill_the_memory(monkeypatch):
    """3 MB that unpack into 3 GB. The limit ends it long before."""
    monkeypatch.setattr(statement_process, "SECONDS", 30)
    content = pdf_with(packed(b" " * 1_000_000, THREE_GIGABYTES))
    assert len(content) < 4_000_000
    with pytest.raises(InvalidRequest, match="can't be opened|too long"):
        statement_process.read(1, content, None)


def test_a_file_can_not_keep_the_server_busy(monkeypatch):
    monkeypatch.setattr(statement_process, "SECONDS", 2)
    with pytest.raises(InvalidRequest, match="takes too long"):
        statement_process.read(1, pdf_with(packed(b"BT /F1 9 Tf 9 9 Td (abc) Tj ET\n" * 1000, 1000)), None)


def test_a_workbook_that_unpacks_into_a_lot_is_refused():
    file = io.BytesIO()
    with zipfile.ZipFile(file, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("xl/worksheets/sheet1.xml", b" " * (statement_reader.LARGEST_UNPACKED + 1))
    with pytest.raises(InvalidRequest, match="too large"):
        statement_process.read(1, file.getvalue(), None)


def test_the_process_gets_no_secrets(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", "secret")
    assert set(statement_process._environment()) <= {"PATH", "SYSTEMROOT", "LANG", "PYTHONPATH", "PYTHONIOENCODING"}


def test_one_user_can_not_take_every_place(monkeypatch):
    started, go_on = threading.Event(), threading.Event()

    def wait(*_, **__):
        started.set()
        go_on.wait(10)
        raise statement_process.subprocess.TimeoutExpired("python", 1)

    monkeypatch.setattr(statement_process.subprocess, "run", wait)

    def read():
        with pytest.raises(InvalidRequest):
            statement_process.read(1, b"x", None)

    first = threading.Thread(target=read)
    first.start()
    started.wait(10)
    with pytest.raises(TooManyAttempts, match="another statement of yours"):
        statement_process.read(1, b"x", None)
    go_on.set()
    first.join()
    with pytest.raises(InvalidRequest):  # the place is free again
        statement_process.read(1, b"x", None)


def test_a_statement_is_imported_this_way(api, add_account):
    hdfc = add_account(opened_on="2024-01-01")
    sent = {"file": ("hdfc.pdf", files.hdfc(), "application/pdf")}
    assert api.post("/statements/look", files=sent).status_code == 200
    answer = api.post("/statements", files=sent, data={"account_id": hdfc["id"]})
    assert answer.status_code == 201, answer.text
    # The connection was handed back in between, and the history still has it
    assert "hdfc.pdf" in api.get("/activity").text
