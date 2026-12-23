from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

PASSWORD = Field(min_length=8, max_length=128)


class CreateUser(BaseModel):
    email: EmailStr
    password: str = PASSWORD
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(default="", max_length=80)

    @field_validator("email")
    @classmethod
    def lower_case_email(cls, value: str) -> str:
        return value.lower()

    @field_validator("first_name", "last_name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        return value.strip()


class MakeUserInactive(BaseModel):
    password: str | None = None  # not needed for accounts that only use Google


class ChangePassword(BaseModel):
    current_password: str | None = None  # not needed when a Google account sets its first password
    new_password: str = PASSWORD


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
