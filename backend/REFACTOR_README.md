# Ontract B2C — simplified backend

Baseline: a940b40987c45e35c51737abd68925314df4d0fc.

Routes → services → repositories → Django ORM → PostgreSQL.
Models, serializers and tests are consolidated at the marketplace root. URL registry is marketplace/urls.py; shared request helpers are routes/request_helpers.py. Existing services and repositories remain to preserve behavior, including thin service wrappers. Django configuration, signals, admin registration, seed command and four migrations are retained. All 29 API paths and six test methods are retained. No schema edits intended. Demo payments remain demo only.

## Apply on Windows CMD

Extract the archive to Downloads (it contains backend/). From the project root, ensure git status is clean and create a new branch. Remove only the obsolete tracked source paths before copying the replacement files:

    git switch -c refactor/simplify-backend
    git rm -r backend/marketplace/models backend/marketplace/serializers backend/marketplace/tests
    git rm backend/marketplace/routes/common.py backend/marketplace/routes/urls.py
    robocopy "%USERPROFILE%\Downloads\Ontract_B2C_Simplified\backend" backend /E

Adjust the extracted folder path as necessary. Do not use /MIR; retain local .env and .venv. Robocopy exit codes 0–7 normally indicate success or nonfatal differences. Inspect git status and diff. Existing .env must point to ontract_b_to_c; never commit credentials.

    cd backend
    .venv\Scripts\activate
    python -m pip install -r requirements.txt
    python manage.py check
    python manage.py makemigrations --check --dry-run
    python manage.py showmigrations
    python manage.py test marketplace

Django tests create a separate test database by default; ensure it is not configured to use the live database and the local role can create databases. Do not run migrate if the dry run unexpectedly reports schema changes. Start with python manage.py runserver only after checks. Review the diff before committing.

Validation here: Python AST parsing passed for all 42 source files. Django runtime and PostgreSQL tests could not run because dependencies were unavailable in this environment. No claim of runtime compatibility until local tests pass.
