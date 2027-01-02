"""Whether the database has all tables of this version already: then starting takes seconds less.

A free host has a tenth of a processor, and looking for upgrades the usual way loads most of Kosh. In any doubt this says
no, and the usual way finds out and says what is wrong.
"""

import os
import sys
from pathlib import Path

import psycopg2

NEWEST = Path("/etc/kosh/newest-tables")  # written when the image was built

try:
    with psycopg2.connect(os.environ["DATABASE_URL"], connect_timeout=10) as connection, connection.cursor() as cursor:
        cursor.execute("SELECT version_num FROM alembic_version")
        found = [version for (version,) in cursor.fetchall()]
except (psycopg2.Error, KeyError):
    sys.exit(1)
sys.exit(0 if found == NEWEST.read_text().split() else 1)
