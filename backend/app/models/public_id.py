from sqlalchemy import Column, String, text

# 122 random bits written as 22 letters, digits, - and _. The database makes them, so no way of adding a row can
# forget one.
NEW_PUBLIC_ID = "translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/=', '-_')"


class HasPublicId:
    """A random name for a row. Addresses and API answers show this one, never the numeric id."""

    public_id = Column(String(22), nullable=False, unique=True, server_default=text(NEW_PUBLIC_ID))
