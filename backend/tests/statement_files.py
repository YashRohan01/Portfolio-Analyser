# ruff: noqa: E501
"""Statement files made up for the tests, laid out the way Indian banks print them. No real person's data."""

import io

import openpyxl
from msoffcrypto.format.ooxml import OOXMLFile
from reportlab.lib.pagesizes import A4
from reportlab.lib.pdfencrypt import StandardEncryption
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import Paragraph, SimpleDocTemplate, Table, TableStyle

HEIGHT = A4[1]


class Printed:
    """A PDF without lines around its cells. Each row says where its texts stand; "r" ends a text there."""

    def __init__(self, password: str | None = None):
        self.file = io.BytesIO()
        lock = StandardEncryption(password, canPrint=0) if password else None
        self.canvas = Canvas(self.file, pagesize=A4, encrypt=lock)
        self.y = HEIGHT - 60

    def row(self, *cells: tuple, step: float = 12, size: float = 8):
        self.canvas.setFont("Helvetica", size)
        for text, x, *how in cells:
            draw = {"r": self.canvas.drawRightString, "c": self.canvas.drawCentredString}.get(
                how[0] if how else "", self.canvas.drawString
            )
            draw(x, self.y, text)
        self.y -= step
        return self

    def gap(self, points: float):
        self.y -= points
        return self

    def page(self):
        self.canvas.showPage()
        self.y = HEIGHT - 60
        return self

    def done(self) -> bytes:
        self.canvas.save()
        return self.file.getvalue()


def hdfc(password: str | None = None) -> bytes:
    """No lines between rows, the description goes on below, newest last, two pages."""
    pdf = Printed(password)

    def head():
        pdf.row(("Account No : 50100012341234", 320)).gap(10)
        pdf.row(
            ("Date", 45, "c"),
            ("Narration", 150, "c"),
            ("Chq./Ref.No.", 300, "c"),
            ("Value Dt", 355, "c"),
            ("Withdrawal Amt.", 420, "c"),
            ("Deposit Amt.", 490, "c"),
            ("Closing Balance", 550, "c"),
        ).gap(4)

    def line(day, text, ref, out, into, balance, *more):
        pdf.row(
            (day, 30),
            (text, 65),
            (ref, 262),
            (day, 340),
            (out, 445, "r"),
            (into, 510, "r"),
            (balance, 575, "r"),
        )
        for extra in more:
            pdf.row((extra, 65))

    head()
    line("01/01/24", "UPI-SWIGGY-SWIGGY@YBL-YESB0000001-", "0000400112345678", "450.00", "", "49,550.00",
         "400112345678-PAYMENT FROM PHONE")  # fmt: skip
    line("02/01/24", "NEFT CR-CITI0000001-INFOSYS LIMITED-ASHA", "CITIN24012345", "", "1,25,000.00", "1,74,550.00",
         "RAO-CITIN24012345")  # fmt: skip
    line("03/01/24", "ATW-416021XXXXXX1234-S1ANBG12-BANGALORE", "0000000000001234", "5,000.00", "", "1,69,550.00")
    pdf.row(("HDFC BANK LIMITED", 30)).row(("*Closing balance includes funds earmarked for hold", 30)).page()
    head()
    line("05/01/24", "UPI-SWIGGY-SWIGGY@YBL-YESB0000001-", "0000400512345678", "350.00", "", "1,69,200.00",
         "400512345678-DINNER")  # fmt: skip
    line("08/01/24", "UPI-RAHUL SHARMA-RAHUL.S@OKAXIS-", "0000400812345678", "2,000.00", "", "1,67,200.00",
         "UTIB0000001-400812345678-TRIP")  # fmt: skip
    pdf.gap(14).row(("STATEMENT SUMMARY :-", 30))
    pdf.row(("Opening Balance", 60), ("Debits", 250), ("Credits", 350), ("Closing Bal", 450))
    pdf.row(("50,000.00", 60), ("7,800.00", 250), ("1,25,000.00", 350), ("1,67,200.00", 450))
    return pdf.done()


def ruled(password: str | None = None) -> bytes:
    """Lines around every cell, wrapped dates and descriptions, newest first, as SBI and Kotak print them."""
    file = io.BytesIO()
    lock = StandardEncryption(password) if password else None
    rows = [
        ["Txn Date", "Value\nDate", "Description", "Ref No./Cheque\nNo.", "Debit", "Credit", "Balance"],
        ["9 Jan\n2024", "9 Jan\n2024", "TO TRANSFER-UPI/DR/\n400912345678/ZEPTO/\nYESB/zepto@ybl/UPI--", "TRANSFER\nTO 1", "620.00", "", "28,880.00"],
        ["7 Jan\n2024", "7 Jan\n2024", "BY TRANSFER-UPI/CR/\n400712345678/MEERA/\nHDFC/meera@ok/rent--", "TRANSFER\nFROM 2", "", "9,500.00", "29,500.00"],
        ["4 Jan\n2024", "4 Jan\n2024", "ATM WDL-ATM CASH 1234\nMG ROAD--", "", "1,000.00", "", "20,000.00"],
    ]  # fmt: skip
    style = TableStyle([("GRID", (0, 0), (-1, -1), 0.5, "black"), ("FONTSIZE", (0, 0), (-1, -1), 7)])
    title = Paragraph("Account Number : 00000031234561234")
    SimpleDocTemplate(file, pagesize=A4, encrypt=lock).build([title, Table(rows, style=style)])
    return file.getvalue()


def centred() -> bytes:
    """The date stands beside the middle line of the description, and one heading takes two lines."""
    pdf = Printed()
    pdf.row(("Withdrawals", 440, "c"), ("Deposits", 500, "c"))
    pdf.row(
        ("Date", 45, "c"), ("Particulars", 200, "c"), ("(Rs.)", 440, "c"), ("(Rs.)", 500, "c"), ("Balance", 560, "c")
    )
    pdf.gap(10)
    for day, texts, out, into, balance in [
        ("02-01-2024", ["UPI/P2M/400212345678/", "BLINKIT/groceries", "/AXIS BANK"], "899.00", "", "9101.00"),
        ("03-01-2024", ["UPI/P2A/400312345678/", "MEERA NAIR/lunch", "/HDFC BANK"], "250.00", "", "8851.00"),
        ("04-01-2024", ["NEFT/N004/ACME", "PAYROLL SERVICES", "/ICICI BANK"], "", "50000.00", "58851.00"),
    ]:
        pdf.row((texts[0], 90), step=10)
        pdf.row((day, 25), (texts[1], 90), (out, 460, "r"), (into, 520, "r"), (balance, 580, "r"), step=10)
        pdf.row((texts[2], 90), step=10).gap(12)
    return pdf.done()


def card() -> bytes:
    """A credit card: one amount, "Cr" for what was paid back, and other figures around the list."""
    pdf = Printed()
    pdf.row(("Card No: 4160 21XX XXXX 9876", 30))
    pdf.row(("Total Dues", 30), ("Minimum Amount Due", 150), ("Payment Due Date", 300))
    pdf.row(("12,450.00", 30), ("620.00", 150), ("05/02/2024", 300)).gap(12)
    pdf.row(("Date", 30), ("Transaction Description", 110), ("Reward Points", 360), ("Amount (in Rs.)", 540, "r"))
    for day, text, points, amount in [
        ("04/01/2024 21:10:05", "SWIGGY BANGALORE IN", "8", "412.00"),
        ("06/01/2024 10:00:00", "PAYU*NETFLIX MUMBAI", "12", "649.00"),
        ("09/01/2024", "BBPS PAYMENT RECEIVED (Ref# 00000123)", "", "9,000.00 Cr"),
        ("12/01/2024 18:20:00", "MYNTRA REFUND", "", "1,299.00 Cr"),
    ]:
        pdf.row((day, 30), (text, 110), (points, 390, "r"), (amount, 540, "r"))
    return pdf.done()


def scanned() -> bytes:
    pdf = Printed()
    pdf.canvas.rect(50, 50, 200, 200)
    return pdf.done()


HDFC_CSV = """HDFC BANK Ltd.,,,,,,
Statement of account,,,,,,
Date,Narration,Value Dat,Debit Amount,Credit Amount,Chq/Ref Number,Closing Balance
01/01/24,UPI-ZOMATO-ZOMATO@HDFCBANK-HDFC0000001-400112345678-UPI,01/01/24,300.00,0.00,400112345678,9700.00
02/01/24,INTEREST PAID TILL 31-DEC-2023,02/01/24,0.00,81.00,000000000000,9781.00
"""


def workbook(password: str | None = None) -> bytes:
    book = openpyxl.Workbook()
    sheet = book.active
    for row in [
        ["Detailed Statement"],
        ["S No.", "Value Date", "Transaction Date", "Cheque Number", "Transaction Remarks", "Withdrawal Amount (INR )",
         "Deposit Amount (INR )", "Balance (INR )"],
        [1, "03/01/2024", "03/01/2024", "-", "UPI/Uber India/uber@icici/Payment/ICICI Bank/400312345678", 240, 0, 4760],
        [2, "04/01/2024", "04/01/2024", "-", "UPI/Uber India/uber@icici/Payment/ICICI Bank/400412345678", 260.5, 0, 4499.5],
    ]:  # fmt: skip
        sheet.append(row)
    plain, locked = io.BytesIO(), io.BytesIO()
    book.save(plain)
    if not password:
        return plain.getvalue()
    OOXMLFile(plain).encrypt(password, locked)
    return locked.getvalue()
