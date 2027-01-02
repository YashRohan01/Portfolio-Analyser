from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

# The ones that guessing programs try first, of 8 characters or more. They are compared without capitals.
_COMMON = """
    00000000 11111111 12341234 123123123 12345678 123456789 1234567890 12344321 87654321 987654321 9876543210
    88888888 abcd1234 abc12345 abcdefgh admin123 admin1234 administrator asdfasdf asdfghjkl baseball bharat123
    changeme cricket123 dragon123 football ganesh123 hello123 iloveyou india123 india@123 jaihind123 krishna123
    letmein1 letmein123 lovely123 monkey123 p@ssw0rd p@ssword pass1234 pass@123 passw0rd password password1
    password12 password123 password@123 princess q1w2e3r4 qazwsxedc qwer1234 qwerty12 qwerty123 qwertyui qwertyuiop
    sachin123 shadow123 sunshine superman test1234 trustno1 welcome1 welcome123 welcome@123 whatever zaq12wsx
"""
COMMON = frozenset(_COMMON.split())


def _not_common(value: str) -> str:
    if value.lower() in COMMON or len(set(value)) < 3:
        raise ValueError("This password is one of the first that somebody would guess. Choose another one")
    return value


Password = Annotated[str, Field(min_length=8, max_length=128), AfterValidator(_not_common)]


class CreateUser(BaseModel):
    email: EmailStr
    password: Password
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(default="", max_length=80)

    @field_validator("email")
    @classmethod
    def lower_case_email(cls, value: str) -> str:
        return value.lower()

    @model_validator(mode="after")
    def password_is_not_the_email(self):
        if self.password.lower() in (self.email, self.email.partition("@")[0]):
            raise ValueError("Choose a password that isn't your email address")
        return self

    @field_validator("first_name", "last_name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        return value.strip()


class MakeUserInactive(BaseModel):
    password: str | None = Field(None, max_length=128)  # not needed for accounts that only use Google


class ChangePassword(BaseModel):
    current_password: str | None = Field(None, max_length=128)  # not for the first one of a Google account
    new_password: Password


class UsernameIn(BaseModel):
    username: str = Field(max_length=60)


class UsernameCheck(BaseModel):
    username: str  # as it would be saved
    problem: str | None  # empty when it is free


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    username: str | None  # empty until it is chosen, right after the first login
    email: str
    first_name: str | None
    last_name: str | None
    has_password: bool
    google_linked: bool
    awaits_confirmation: bool  # an email with a link is on its way
