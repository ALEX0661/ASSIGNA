"""
One-time CLI helper to create or promote a System Admin (Super Admin) account
above all Department Deans.

Usage:
    .\venv\Scripts\python.exe scripts\create_super_admin.py <email> [password]
"""
import sys
from pathlib import Path
from dotenv import load_dotenv

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

load_dotenv(BACKEND_ROOT / ".env")

import app.core.firebase  # noqa: F401 - initializes Firebase Admin
from firebase_admin import auth as firebase_auth


def main():
    if len(sys.argv) < 2:
        print("Usage: python scripts/create_super_admin.py <email> [password]")
        sys.exit(1)

    email = sys.argv[1].strip().lower()
    password = sys.argv[2].strip() if len(sys.argv) >= 3 else None

    try:
        user = firebase_auth.get_user_by_email(email)
        print(f"Found existing user: {user.uid} ({email})")
    except firebase_auth.UserNotFoundError:
        if not password or len(password) < 6:
            print("User does not exist yet — please provide a password (min 6 chars).")
            sys.exit(1)
        user = firebase_auth.create_user(
            email=email,
            password=password,
            display_name="SYSTEM ADMIN",
        )
        print(f"Created new user: {user.uid} ({email})")

    existing_claims = dict(user.custom_claims or {})
    existing_claims.update({
        "role": existing_claims.get("role") or "super_admin",
        "isSuperAdmin": True,
    })
    firebase_auth.set_custom_user_claims(user.uid, existing_claims)
    print(f"Super Admin access granted to {email}. Claims: {existing_claims}")
    print("Sign in at: /login/super-admin")


if __name__ == "__main__":
    main()
