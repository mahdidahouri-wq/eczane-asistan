import math
import secrets
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from typing import List, Optional

from app.core.config import settings


def init_db() -> None:
    """Üyelik ve çoklu eczane tablolarını oluşturur (SQLite)."""
    with get_connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pharmacies (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                gln_number TEXT,
                plan TEXT NOT NULL DEFAULT 'trial',
                is_active INTEGER NOT NULL DEFAULT 1,
                trial_ends_at TEXT,
                created_at TEXT NOT NULL
            )
            """
        )
        if not _is_postgres():
            # Eski SQLite veritabanı varsa trial_ends_at sütununu güvenle ekle
            cols = [r[1] for r in conn.execute("PRAGMA table_info(pharmacies)").fetchall()]
            if "trial_ends_at" not in cols:
                conn.execute("ALTER TABLE pharmacies ADD COLUMN trial_ends_at TEXT")

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                pharmacy_id TEXT NOT NULL,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'pharmacist',
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sister_groups (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                invite_code TEXT NOT NULL UNIQUE,
                created_by_pharmacy_id TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sister_group_members (
                group_id TEXT NOT NULL,
                pharmacy_id TEXT NOT NULL,
                joined_at TEXT NOT NULL,
                PRIMARY KEY (group_id, pharmacy_id),
                FOREIGN KEY (group_id) REFERENCES sister_groups(id),
                FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
            )
            """
        )
        # Eski tek-gruplu SQLite tablosu varsa UNIQUE(pharmacy_id) kısıtını güvenle kaldır
        table_sql_row = None if _is_postgres() else conn.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='sister_group_members'"
        ).fetchone()
        if table_sql_row and "UNIQUE" in (table_sql_row[0] or "").upper():
            conn.execute("ALTER TABLE sister_group_members RENAME TO sister_group_members_old")
            conn.execute(
                """
                CREATE TABLE sister_group_members (
                    group_id TEXT NOT NULL,
                    pharmacy_id TEXT NOT NULL,
                    joined_at TEXT NOT NULL,
                    PRIMARY KEY (group_id, pharmacy_id),
                    FOREIGN KEY (group_id) REFERENCES sister_groups(id),
                    FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
                )
                """
            )
            conn.execute(
                """
                INSERT OR IGNORE INTO sister_group_members (group_id, pharmacy_id, joined_at)
                SELECT group_id, pharmacy_id, joined_at FROM sister_group_members_old
                """
            )
            conn.execute("DROP TABLE sister_group_members_old")

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pharmacy_stock_snapshot (
                pharmacy_id TEXT NOT NULL,
                item_key TEXT NOT NULL,
                barcode TEXT NOT NULL,
                product_name TEXT NOT NULL,
                stock REAL NOT NULL,
                monthly_avg_sales REAL,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (pharmacy_id, item_key),
                FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
            )
            """
        )
        if not _is_postgres():
            snap_cols = [r[1] for r in conn.execute("PRAGMA table_info(pharmacy_stock_snapshot)").fetchall()]
            if "monthly_avg_sales" not in snap_cols:
                conn.execute("ALTER TABLE pharmacy_stock_snapshot ADD COLUMN monthly_avg_sales REAL")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pharmacy_ignored_products (
                pharmacy_id TEXT NOT NULL,
                item_key TEXT NOT NULL,
                barcode TEXT NOT NULL,
                product_name TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (pharmacy_id, item_key),
                FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pharmacy_out_of_stock_list (
                pharmacy_id TEXT NOT NULL,
                item_key TEXT NOT NULL,
                barcode TEXT NOT NULL,
                product_name TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (pharmacy_id, item_key),
                FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sister_group_notes (
                id TEXT PRIMARY KEY,
                group_id TEXT NOT NULL,
                pharmacy_id TEXT NOT NULL,
                pharmacy_name TEXT NOT NULL,
                author_name TEXT NOT NULL,
                message TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (group_id) REFERENCES sister_groups(id),
                FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_sister_group_notes_gid ON sister_group_notes(group_id, created_at)"
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sister_group_note_reads (
                group_id TEXT NOT NULL,
                pharmacy_id TEXT NOT NULL,
                last_read_at TEXT NOT NULL,
                PRIMARY KEY (group_id, pharmacy_id),
                FOREIGN KEY (group_id) REFERENCES sister_groups(id),
                FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pharmacy_payments (
                id TEXT PRIMARY KEY,
                pharmacy_id TEXT NOT NULL,
                payee TEXT NOT NULL,
                amount REAL NOT NULL,
                due_date TEXT NOT NULL,
                note TEXT NOT NULL DEFAULT '',
                is_paid INTEGER NOT NULL DEFAULT 0,
                paid_at TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_pharmacy_payments_due ON pharmacy_payments(pharmacy_id, due_date)"
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS site_visits (
                visitor_key TEXT NOT NULL,
                visit_date TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (visitor_key, visit_date)
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_site_visits_date ON site_visits(visit_date)"
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pharmacy_hike_simulations (
                pharmacy_id TEXT PRIMARY KEY,
                payload_json TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pharmacy_seasonal_analysis (
                pharmacy_id TEXT PRIMARY KEY,
                payload_json TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pharmacy_stock_history (
                pharmacy_id TEXT NOT NULL,
                item_key TEXT NOT NULL,
                barcode TEXT NOT NULL,
                product_name TEXT NOT NULL,
                zero_hit_count INTEGER NOT NULL DEFAULT 0,
                low_hit_count INTEGER NOT NULL DEFAULT 0,
                total_seen_count INTEGER NOT NULL DEFAULT 0,
                last_stock REAL NOT NULL DEFAULT 0,
                last_seen_at TEXT NOT NULL,
                custom_min_threshold INTEGER,
                dismissed_at TEXT,
                PRIMARY KEY (pharmacy_id, item_key),
                FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS product_catalog (
                barcode TEXT PRIMARY KEY,
                product_name TEXT NOT NULL,
                normalized_name TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_product_catalog_norm_name ON product_catalog(normalized_name)"
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pharmacy_monthly_sales (
                pharmacy_id TEXT NOT NULL,
                item_key TEXT NOT NULL,
                year_month TEXT NOT NULL,
                barcode TEXT NOT NULL,
                product_name TEXT NOT NULL,
                season TEXT NOT NULL,
                qty_sold REAL NOT NULL,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (pharmacy_id, item_key, year_month),
                FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_monthly_sales_pharmacy_ym ON pharmacy_monthly_sales(pharmacy_id, year_month)"
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pharmacy_sales_history_meta (
                pharmacy_id TEXT PRIMARY KEY,
                min_date TEXT NOT NULL,
                max_date TEXT NOT NULL,
                covered_days INTEGER NOT NULL,
                months_count INTEGER NOT NULL,
                unique_products INTEGER NOT NULL,
                total_units REAL NOT NULL,
                has_second_year INTEGER NOT NULL DEFAULT 0,
                last_filename TEXT,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pharmacy_stock_memory_meta (
                pharmacy_id TEXT PRIMARY KEY,
                unique_products INTEGER NOT NULL DEFAULT 0,
                total_units REAL NOT NULL DEFAULT 0,
                last_filename TEXT,
                last_source TEXT NOT NULL DEFAULT 'stock_report',
                last_sales_applied_at TEXT,
                last_sales_applied_units REAL NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
            )
            """
        )
        conn.commit()


def _is_postgres() -> bool:
    url = (settings.DATABASE_URL or "").strip().lower()
    return url.startswith("postgres://") or url.startswith("postgresql://")


class _PgConnWrapper:
    """psycopg2 bağlantısını sqlite3.Connection arayüzüne uyarlar (? -> %s, RealDictCursor)."""

    def __init__(self, raw_conn, real_dict_cursor_cls):
        self._conn = raw_conn
        self._cursor_cls = real_dict_cursor_cls

    def execute(self, sql: str, params=()):
        pg_sql = sql.replace("?", "%s")
        cur = self._conn.cursor(cursor_factory=self._cursor_cls)
        cur.execute(pg_sql, params or ())
        return cur

    def executemany(self, sql: str, seq_of_params):
        pg_sql = sql.replace("?", "%s")
        cur = self._conn.cursor(cursor_factory=self._cursor_cls)
        params_list = list(seq_of_params)
        if not params_list:
            return cur
        from psycopg2.extras import execute_batch
        execute_batch(cur, pg_sql, params_list, page_size=500)
        return cur

    def commit(self):
        self._conn.commit()

    def close(self):
        self._conn.close()


@contextmanager
def get_connection():
    if _is_postgres():
        import psycopg2
        from psycopg2.extras import RealDictCursor

        dsn = settings.DATABASE_URL.strip()
        if dsn.startswith("postgres://"):
            dsn = "postgresql://" + dsn[len("postgres://") :]
        raw_conn = psycopg2.connect(dsn)
        wrapped = _PgConnWrapper(raw_conn, RealDictCursor)
        try:
            yield wrapped
        finally:
            wrapped.close()
    else:
        conn = sqlite3.connect(settings.SQLITE_PATH, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
        finally:
            conn.close()


def calc_trial_days_left(plan: str, trial_ends_at: Optional[str], role: str) -> Optional[int]:
    """Deneme planındaki hesap için kalan gün sayısını döndürür (0 veya negatifse dolmuş)."""
    if role == "admin" or plan != "trial" or not trial_ends_at:
        return None
    try:
        ends = datetime.fromisoformat(trial_ends_at)
        delta_sec = (ends - datetime.utcnow()).total_seconds()
        if delta_sec <= 0:
            return 0
        return max(1, math.ceil(delta_sec / 86400))
    except ValueError:
        return None


def is_trial_expired(plan: str, trial_ends_at: Optional[str], role: str) -> bool:
    """Deneme süresinin dolup dolmadığını kontrol eder."""
    if role == "admin" or plan != "trial" or not trial_ends_at:
        return False
    try:
        return datetime.utcnow() > datetime.fromisoformat(trial_ends_at)
    except ValueError:
        return False


def create_pharmacy_and_user(
    pharmacy_name: str,
    full_name: str,
    email: str,
    password_hash: str,
    gln_number: Optional[str] = None,
) -> dict:
    """Yeni eczane hesabı oluşturur. İlk kayıt 'admin' (pro), sonrakiler 14 günlük 'trial' olur."""
    pharmacy_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())
    now_dt = datetime.utcnow()
    now = now_dt.isoformat()
    norm_email = email.strip().lower()

    with get_connection() as conn:
        existing = conn.execute("SELECT id FROM users WHERE email = ?", (norm_email,)).fetchone()
        if existing:
            raise ValueError("Bu e-posta adresiyle kayıtlı bir hesap zaten mevcut.")

        if settings.ADMIN_EMAIL:
            # Sabit yönetici modu aktif: kayıt olan herkes normal eczane + 14 gün deneme olur
            role = "pharmacist"
            plan = "trial"
            trial_ends_at = (now_dt + timedelta(days=settings.TRIAL_DAYS)).isoformat()
        else:
            user_count = conn.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()["cnt"]
            if user_count == 0:
                role = "admin"
                plan = "pro"
                trial_ends_at = None
            else:
                role = "pharmacist"
                plan = "trial"
                trial_ends_at = (now_dt + timedelta(days=settings.TRIAL_DAYS)).isoformat()

        conn.execute(
            """
            INSERT INTO pharmacies (id, name, gln_number, plan, is_active, trial_ends_at, created_at)
            VALUES (?, ?, ?, ?, 1, ?, ?)
            """,
            (
                pharmacy_id,
                pharmacy_name.strip(),
                gln_number.strip() if gln_number else None,
                plan,
                trial_ends_at,
                now,
            ),
        )
        conn.execute(
            """
            INSERT INTO users (id, pharmacy_id, full_name, email, password_hash, role, is_active, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 1, ?)
            """,
            (user_id, pharmacy_id, full_name.strip(), norm_email, password_hash, role, now),
        )
        conn.commit()

    return {
        "id": user_id,
        "pharmacy_id": pharmacy_id,
        "pharmacy_name": pharmacy_name.strip(),
        "full_name": full_name.strip(),
        "email": norm_email,
        "role": role,
        "plan": plan,
        "trial_days_left": calc_trial_days_left(plan, trial_ends_at, role),
    }


def get_user_by_email(email: str) -> Optional[dict]:
    norm_email = email.strip().lower()
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT u.id, u.pharmacy_id, u.full_name, u.email, u.password_hash, u.role, u.is_active,
                   p.name AS pharmacy_name, p.plan, p.trial_ends_at, p.is_active AS pharmacy_active
            FROM users u
            JOIN pharmacies p ON u.pharmacy_id = p.id
            WHERE u.email = ?
            """,
            (norm_email,),
        ).fetchone()
    return dict(row) if row else None


def get_user_by_id(user_id: str) -> Optional[dict]:
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT u.id, u.pharmacy_id, u.full_name, u.email, u.role, u.is_active,
                   p.name AS pharmacy_name, p.gln_number, p.plan, p.trial_ends_at
            FROM users u
            JOIN pharmacies p ON u.pharmacy_id = p.id
            WHERE u.id = ? AND u.is_active = 1 AND p.is_active = 1
            """,
            (user_id,),
        ).fetchone()
    return dict(row) if row else None


def list_all_pharmacies() -> List[dict]:
    """Yönetici paneli için tüm üye eczaneleri ve kalan deneme günlerini listeler."""
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT p.id AS pharmacy_id, p.name AS pharmacy_name, p.gln_number, p.plan,
                   p.is_active, p.trial_ends_at, p.created_at,
                   u.full_name, u.email, u.role
            FROM pharmacies p
            JOIN users u ON u.pharmacy_id = p.id
            ORDER BY p.created_at DESC
            """
        ).fetchall()
    result = []
    for r in rows:
        item = dict(r)
        item["trial_days_left"] = calc_trial_days_left(
            item["plan"], item.get("trial_ends_at"), item["role"]
        )
        result.append(item)
    return result


def update_pharmacy_account(
    pharmacy_id: str,
    is_active: Optional[bool] = None,
    plan: Optional[str] = None,
    extend_trial_days: Optional[int] = None,
) -> Optional[dict]:
    """Bir eczanenin aktiflik durumunu, planını veya deneme süresini günceller."""
    with get_connection() as conn:
        existing = conn.execute(
            "SELECT id, plan, trial_ends_at FROM pharmacies WHERE id = ?",
            (pharmacy_id,),
        ).fetchone()
        if not existing:
            return None

        if is_active is not None:
            val = 1 if is_active else 0
            conn.execute("UPDATE pharmacies SET is_active = ? WHERE id = ?", (val, pharmacy_id))
            conn.execute("UPDATE users SET is_active = ? WHERE pharmacy_id = ?", (val, pharmacy_id))

        if plan is not None:
            conn.execute("UPDATE pharmacies SET plan = ? WHERE id = ?", (plan, pharmacy_id))

        if extend_trial_days is not None and extend_trial_days > 0:
            new_end = (datetime.utcnow() + timedelta(days=extend_trial_days)).isoformat()
            conn.execute(
                "UPDATE pharmacies SET plan = 'trial', is_active = 1, trial_ends_at = ? WHERE id = ?",
                (new_end, pharmacy_id),
            )
            conn.execute("UPDATE users SET is_active = 1 WHERE pharmacy_id = ?", (pharmacy_id,))

        conn.commit()

        row = conn.execute(
            """
            SELECT p.id AS pharmacy_id, p.name AS pharmacy_name, p.gln_number, p.plan,
                   p.is_active, p.trial_ends_at, p.created_at,
                   u.full_name, u.email, u.role
            FROM pharmacies p
            JOIN users u ON u.pharmacy_id = p.id
            WHERE p.id = ?
            """,
            (pharmacy_id,),
        ).fetchone()
    if not row:
        return None
    item = dict(row)
    item["trial_days_left"] = calc_trial_days_left(
        item["plan"], item.get("trial_ends_at"), item["role"]
    )
    return item



def _generate_invite_code() -> str:
    chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "KRD-" + "".join(secrets.choice(chars) for _ in range(4))


def list_sister_groups(pharmacy_id: str) -> List[dict]:
    """Eczanenin üye olduğu tüm kardeş eczane gruplarını ve üye stok özetlerini döndürür."""
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT g.id, g.name, g.invite_code, g.created_by_pharmacy_id, g.created_at
            FROM sister_group_members m
            JOIN sister_groups g ON g.id = m.group_id
            WHERE m.pharmacy_id = ?
            ORDER BY g.created_at ASC
            """,
            (pharmacy_id,),
        ).fetchall()

        groups = []
        for row in rows:
            members = conn.execute(
                """
                SELECT p.id AS pharmacy_id,
                       p.name AS pharmacy_name,
                       m.joined_at,
                       COUNT(s.item_key) AS shared_items_count,
                       SUM(CASE WHEN s.monthly_avg_sales IS NOT NULL THEN 1 ELSE 0 END) AS sales_items_count,
                       MAX(s.updated_at) AS last_synced_at
                FROM sister_group_members m
                JOIN pharmacies p ON p.id = m.pharmacy_id
                LEFT JOIN pharmacy_stock_snapshot s ON s.pharmacy_id = p.id
                WHERE m.group_id = ?
                GROUP BY p.id, p.name, m.joined_at
                ORDER BY p.name ASC
                """,
                (row["id"],),
            ).fetchall()
            groups.append(
                {
                    "group_id": row["id"],
                    "name": row["name"],
                    "invite_code": row["invite_code"],
                    "created_at": row["created_at"],
                    "members": [dict(m) for m in members],
                }
            )
    return groups


def get_sister_group_info(pharmacy_id: str, group_id: Optional[str] = None) -> Optional[dict]:
    groups = list_sister_groups(pharmacy_id)
    if not groups:
        return None
    if group_id:
        for g in groups:
            if g["group_id"] == group_id:
                return g
        return None
    return groups[0]


def create_sister_group(pharmacy_id: str, name: str) -> dict:
    """Yeni bir kapalı kardeş eczane grubu oluşturur (aynı eczane birden fazla grup kurabilir)."""
    group_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()
    clean_name = name.strip()
    if not clean_name:
        raise ValueError("Grup adı boş olamaz.")

    with get_connection() as conn:
        invite_code = _generate_invite_code()
        for _ in range(10):
            collision = conn.execute(
                "SELECT id FROM sister_groups WHERE invite_code = ?", (invite_code,)
            ).fetchone()
            if not collision:
                break
            invite_code = _generate_invite_code()

        conn.execute(
            """
            INSERT INTO sister_groups (id, name, invite_code, created_by_pharmacy_id, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (group_id, clean_name, invite_code, pharmacy_id, now),
        )
        conn.execute(
            """
            INSERT INTO sister_group_members (group_id, pharmacy_id, joined_at)
            VALUES (?, ?, ?)
            """,
            (group_id, pharmacy_id, now),
        )
        conn.commit()

    return get_sister_group_info(pharmacy_id, group_id)


def join_sister_group(pharmacy_id: str, invite_code: str) -> dict:
    """Davet koduyla bir kardeş eczane grubuna katılır (birden fazla gruba katılma destekli)."""
    code = invite_code.strip().upper()
    if not code:
        raise ValueError("Lütfen geçerli bir davet kodu girin.")

    now = datetime.utcnow().isoformat()
    with get_connection() as conn:
        group = conn.execute(
            "SELECT id FROM sister_groups WHERE invite_code = ?", (code,)
        ).fetchone()
        if not group:
            raise ValueError("Bu davet koduna ait bir kardeş eczane grubu bulunamadı.")

        already = conn.execute(
            "SELECT 1 FROM sister_group_members WHERE group_id = ? AND pharmacy_id = ?",
            (group["id"], pharmacy_id),
        ).fetchone()
        if already:
            raise ValueError("Bu kardeş eczane grubuna zaten üyesiniz.")

        conn.execute(
            """
            INSERT INTO sister_group_members (group_id, pharmacy_id, joined_at)
            VALUES (?, ?, ?)
            """,
            (group["id"], pharmacy_id, now),
        )
        conn.commit()

    return get_sister_group_info(pharmacy_id, group["id"])


def leave_sister_group(pharmacy_id: str, group_id: Optional[str] = None) -> bool:
    """Belirtilen gruptan (veya group_id yoksa ilk gruptan) çıkar; son üye çıkarsa grubu siler."""
    with get_connection() as conn:
        if group_id:
            row = conn.execute(
                "SELECT group_id FROM sister_group_members WHERE pharmacy_id = ? AND group_id = ?",
                (pharmacy_id, group_id),
            ).fetchone()
        else:
            row = conn.execute(
                "SELECT group_id FROM sister_group_members WHERE pharmacy_id = ? LIMIT 1",
                (pharmacy_id,),
            ).fetchone()
        if not row:
            return False

        target_group_id = row["group_id"]
        conn.execute(
            "DELETE FROM sister_group_members WHERE pharmacy_id = ? AND group_id = ?",
            (pharmacy_id, target_group_id),
        )
        remaining = conn.execute(
            "SELECT COUNT(*) AS cnt FROM sister_group_members WHERE group_id = ?",
            (target_group_id,),
        ).fetchone()["cnt"]
        if remaining == 0:
            conn.execute("DELETE FROM sister_groups WHERE id = ?", (target_group_id,))
        conn.commit()
    return True


def replace_pharmacy_stock_snapshot(pharmacy_id: str, items: List[dict]) -> dict:
    """Eczanenin paylaştığı stok + varsa aylık ortalama çıkış anlık görüntüsünü günceller."""
    now = datetime.utcnow().isoformat()
    deduped = {}
    sales_count = 0
    for item in items:
        barcode = str(item.get("barcode") or "-").strip() or "-"
        product_name = str(item.get("product_name") or "").strip()
        stock = float(item.get("stock") or 0.0)
        monthly_sales = item.get("monthly_avg_sales")
        monthly_val = round(float(monthly_sales), 2) if monthly_sales is not None else None
        if not product_name:
            continue
        if monthly_val is not None:
            sales_count += 1
        norm_name = product_name.casefold()
        key = f"b:{barcode.lower()}" if barcode != "-" else f"n:{norm_name}"
        if key in deduped:
            prev = deduped[key]
            prev_name = prev[3]
            prev_stock = prev[4]
            prev_sales = prev[5]
            if prev_sales is not None and monthly_val is not None:
                monthly_val = round(prev_sales + monthly_val, 2)
            elif prev_sales is not None and monthly_val is None:
                monthly_val = prev_sales
            # Aynı anahtarda mükerrer satır geldiğinde dolu/pozitif stoğu 0 ile ezme
            if stock == 0.0 and prev_stock != 0.0:
                stock = prev_stock
                product_name = prev_name
        deduped[key] = (pharmacy_id, key, barcode, product_name, stock, monthly_val, now)

    with get_connection() as conn:
        conn.execute("DELETE FROM pharmacy_stock_snapshot WHERE pharmacy_id = ?", (pharmacy_id,))
        if deduped:
            conn.executemany(
                """
                INSERT INTO pharmacy_stock_snapshot
                    (pharmacy_id, item_key, barcode, product_name, stock, monthly_avg_sales, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                list(deduped.values()),
            )
        conn.commit()

    return {"shared_count": len(deduped), "sales_count": sales_count, "updated_at": now}


def clear_pharmacy_stock_snapshot(pharmacy_id: str) -> int:
    """Eczanenin paylaştığı tüm stok kayıtlarını siler."""
    with get_connection() as conn:
        cur = conn.execute("DELETE FROM pharmacy_stock_snapshot WHERE pharmacy_id = ?", (pharmacy_id,))
        conn.commit()
        return cur.rowcount


def _get_members_for_group_ids(conn, group_ids: List[str], pharmacy_id: str, include_self: bool = True) -> List[dict]:
    if not group_ids:
        return []
    placeholders = ",".join("?" for _ in group_ids)
    if include_self:
        rows = conn.execute(
            f"""
            SELECT DISTINCT p.id AS pharmacy_id, p.name AS pharmacy_name
            FROM sister_group_members m
            JOIN pharmacies p ON p.id = m.pharmacy_id
            WHERE m.group_id IN ({placeholders})
            """,
            group_ids,
        ).fetchall()
    else:
        rows = conn.execute(
            f"""
            SELECT DISTINCT p.id AS pharmacy_id, p.name AS pharmacy_name
            FROM sister_group_members m
            JOIN pharmacies p ON p.id = m.pharmacy_id
            WHERE m.group_id IN ({placeholders}) AND p.id != ?
            """,
            [*group_ids, pharmacy_id],
        ).fetchall()
    return [dict(r) for r in rows]


def search_sister_group_stock(
    pharmacy_id: str,
    query: str = "",
    group_id: Optional[str] = None,
    limit: int = 200,
) -> dict:
    """Seçilen gruptaki tüm eczanelerin birleştirilmiş stoğunu, aylık çıkışını ve yeterlilik gününü döndürür."""
    q = query.strip().casefold()
    with get_connection() as conn:
        if group_id:
            chk = conn.execute(
                "SELECT group_id FROM sister_group_members WHERE pharmacy_id = ? AND group_id = ?",
                (pharmacy_id, group_id),
            ).fetchone()
            target_ids = [chk["group_id"]] if chk else []
        else:
            row = conn.execute(
                "SELECT group_id FROM sister_group_members WHERE pharmacy_id = ? LIMIT 1",
                (pharmacy_id,),
            ).fetchone()
            target_ids = [row["group_id"]] if row else []

        members = _get_members_for_group_ids(conn, target_ids, pharmacy_id, include_self=True)
        if not members:
            return {
                "in_group": False,
                "group_id": None,
                "items": [],
                "total_unique_products": 0,
                "total_group_units": 0.0,
                "total_group_monthly_sales": 0.0,
            }

        member_ids = [m["pharmacy_id"] for m in members]
        name_map = {m["pharmacy_id"]: m["pharmacy_name"] for m in members}
        placeholders = ",".join("?" for _ in member_ids)

        rows = conn.execute(
            f"""
            SELECT pharmacy_id, item_key, barcode, product_name, stock, monthly_avg_sales, updated_at
            FROM pharmacy_stock_snapshot
            WHERE pharmacy_id IN ({placeholders})
            """,
            member_ids,
        ).fetchall()

        annual_meta_rows = conn.execute(
            f"""
            SELECT pharmacy_id, months_count, updated_at
            FROM pharmacy_sales_history_meta
            WHERE pharmacy_id IN ({placeholders})
            """,
            member_ids,
        ).fetchall()
        annual_rows = conn.execute(
            f"""
            SELECT pharmacy_id, item_key, barcode, product_name, SUM(qty_sold) AS total_qty
            FROM pharmacy_monthly_sales
            WHERE pharmacy_id IN ({placeholders})
            GROUP BY pharmacy_id, item_key, barcode, product_name
            """,
            member_ids,
        ).fetchall()

    from app.services.barcode_catalog import normalize_product_name, resolve_product_info

    annual_months_map = {r["pharmacy_id"]: max(1, int(r["months_count"] or 12)) for r in annual_meta_rows}
    annual_updated_map = {r["pharmacy_id"]: (r["updated_at"] or "") for r in annual_meta_rows}

    q_norm = normalize_product_name(query)
    grouped = {}

    def _ensure_product_member(key, b, pn, pid):
        if key not in grouped:
            grouped[key] = {
                "barcode": b,
                "product_name": pn,
                "total_stock": 0.0,
                "group_monthly_sales": 0.0,
                "has_sales_data": False,
                "positive_member_count": 0,
                "member_map": {},
            }
        else:
            if grouped[key]["barcode"] == "-" and b != "-":
                grouped[key]["barcode"] = b
            if not grouped[key]["product_name"] and pn:
                grouped[key]["product_name"] = pn
        mm = grouped[key]["member_map"]
        if pid not in mm:
            mm[pid] = {
                "pharmacy_id": pid,
                "pharmacy_name": name_map.get(pid, "Eczane"),
                "stock": 0.0,
                "daily_monthly_avg": None,
                "annual_monthly_avg": None,
                "annual_total_sold": None,
                "annual_months_count": annual_months_map.get(pid),
                "monthly_avg_sales": None,
                "days_of_cover": None,
                "sales_source": "none",
                "updated_at": "",
                "is_self": pid == pharmacy_id,
            }
        return mm[pid]

    # 1) Günlük paylaşılan stok & satış verisi
    for r in rows:
        raw_pn = r["product_name"] or ""
        raw_b = (r["barcode"] or "").strip()
        resolved_b, pn = resolve_product_info(raw_pn, raw_b)
        b = resolved_b if resolved_b else "-"
        if q_norm:
            pn_norm = normalize_product_name(pn)
            if q_norm not in b.casefold() and q_norm not in pn_norm:
                continue
        key = f"b:{b.lower()}" if b != "-" else f"n:{pn.casefold()}"
        m_entry = _ensure_product_member(key, b, pn, r["pharmacy_id"])
        m_entry["stock"] = float(r["stock"] or 0.0)
        m_entry["updated_at"] = r["updated_at"] or ""
        if r["monthly_avg_sales"] is not None:
            m_entry["daily_monthly_avg"] = round(float(r["monthly_avg_sales"]), 2)

    # 2) 1-2 yıllık Satış Hafızası verisi
    for ar in annual_rows:
        raw_pn = ar["product_name"] or ""
        raw_b = (ar["barcode"] or "").strip()
        resolved_b, pn = resolve_product_info(raw_pn, raw_b)
        b = resolved_b if resolved_b else "-"
        if q_norm:
            pn_norm = normalize_product_name(pn)
            if q_norm not in b.casefold() and q_norm not in pn_norm:
                continue
        key = f"b:{b.lower()}" if b != "-" else f"n:{pn.casefold()}"
        pid = ar["pharmacy_id"]
        m_entry = _ensure_product_member(key, b, pn, pid)
        total_qty = float(ar["total_qty"] or 0.0)
        months_cnt = annual_months_map.get(pid, 12)
        m_entry["annual_total_sold"] = round((m_entry["annual_total_sold"] or 0.0) + total_qty, 1)
        m_entry["annual_monthly_avg"] = round(m_entry["annual_total_sold"] / max(1.0, float(months_cnt)), 2)
        m_entry["annual_months_count"] = months_cnt
        if not m_entry["updated_at"]:
            m_entry["updated_at"] = annual_updated_map.get(pid, "")

    items = []
    total_monthly_all = 0.0
    for item in grouped.values():
        member_list = []
        total_stock = 0.0
        group_monthly = 0.0
        has_sales = False
        positive_count = 0

        for m in item["member_map"].values():
            d_avg = m["daily_monthly_avg"]
            a_avg = m["annual_monthly_avg"]
            if d_avg is not None and a_avg is not None:
                eff = d_avg if d_avg > 0 else a_avg
                m["sales_source"] = "both"
            elif a_avg is not None:
                eff = a_avg
                m["sales_source"] = "annual"
            elif d_avg is not None:
                eff = d_avg
                m["sales_source"] = "daily"
            else:
                eff = None
                m["sales_source"] = "none"

            m["monthly_avg_sales"] = round(eff, 2) if eff is not None else None
            if eff is not None and eff > 0:
                m["days_of_cover"] = round(max(0.0, m["stock"]) / (eff / 30.0), 1)
            else:
                m["days_of_cover"] = None

            total_stock += m["stock"]
            if eff is not None:
                has_sales = True
                group_monthly += eff
            if m["stock"] > 0:
                positive_count += 1
            member_list.append(m)

        member_list.sort(key=lambda x: (not x["is_self"], -x["stock"], x["pharmacy_name"]))
        item["members"] = member_list
        item["total_stock"] = round(total_stock, 2)
        item["positive_member_count"] = positive_count
        if has_sales and group_monthly > 0:
            item["group_monthly_sales"] = round(group_monthly, 2)
            item["group_days_of_cover"] = round(max(0.0, item["total_stock"]) / (item["group_monthly_sales"] / 30.0), 1)
            total_monthly_all += item["group_monthly_sales"]
        else:
            item["group_monthly_sales"] = round(group_monthly, 2) if has_sales else None
            item["group_days_of_cover"] = None
        item.pop("has_sales_data", None)
        item.pop("member_map", None)
        items.append(item)

    items.sort(key=lambda x: (-x["total_stock"], x["product_name"].casefold()))
    total_units = round(sum(max(0.0, x["total_stock"]) for x in items), 2)

    return {
        "in_group": True,
        "group_id": target_ids[0],
        "items": items[:limit],
        "total_unique_products": len(items),
        "total_group_units": total_units,
        "total_group_monthly_sales": round(total_monthly_all, 2),
    }


def _norm_barcode_for_match(raw: str) -> str:
    s = str(raw or "").strip()
    if not s or s == "-":
        return ""
    if s.endswith(".0") and s[:-2].isdigit():
        s = s[:-2]
    digits = "".join(ch for ch in s if ch.isdigit())
    if len(digits) >= 6:
        return digits.lstrip("0") or digits
    return s.lower()


def match_sibling_stock_for_items(pharmacy_id: str, query_items: List[dict], include_self: bool = False, include_zero: bool = False) -> dict:
    """Günlük Sipariş listesindeki sıfır/az ürünlerin TÜM gruplardaki kardeş eczane stoklarını döndürür."""
    with get_connection() as conn:
        g_rows = conn.execute(
            "SELECT group_id FROM sister_group_members WHERE pharmacy_id = ?",
            (pharmacy_id,),
        ).fetchall()
        group_ids = [r["group_id"] for r in g_rows]
        if not group_ids:
            return {"in_group": False, "matches": {}}

        siblings = _get_members_for_group_ids(conn, group_ids, pharmacy_id, include_self=include_self)
        if not siblings:
            return {"in_group": True, "matches": {}}

        sib_ids = [s["pharmacy_id"] for s in siblings]
        name_map = {s["pharmacy_id"]: s["pharmacy_name"] for s in siblings}
        placeholders = ",".join("?" for _ in sib_ids)
        rows = conn.execute(
            f"""
            SELECT pharmacy_id, barcode, product_name, stock, monthly_avg_sales, updated_at
            FROM pharmacy_stock_snapshot
            WHERE pharmacy_id IN ({placeholders}) {"" if include_zero else "AND stock > 0"}
            """,
            sib_ids,
        ).fetchall()

    by_barcode = {}
    by_name = {}
    for r in rows:
        entry = {
            "pharmacy_id": r["pharmacy_id"],
            "pharmacy_name": name_map.get(r["pharmacy_id"], "Eczane"),
            "stock": float(r["stock"]),
            "monthly_avg_sales": round(float(r["monthly_avg_sales"]), 2) if r["monthly_avg_sales"] is not None else None,
            "updated_at": r["updated_at"],
        }
        b = _norm_barcode_for_match(r["barcode"] or "-")
        pn = (r["product_name"] or "").strip().casefold()
        if b and b != "-":
            by_barcode.setdefault(b, []).append(entry)
        if pn:
            by_name.setdefault(pn, []).append(entry)

    matches = {}
    for qi in query_items:
        b = str(qi.get("barcode") or "-").strip()
        pn = str(qi.get("product_name") or "").strip()
        match_key = f"{b.lower()}||{pn.casefold()}"
        bn = _norm_barcode_for_match(b)
        found = by_barcode.get(bn, []) if bn else []
        if not found and pn:
            found = by_name.get(pn.casefold(), [])
        if found:
            matches[match_key] = sorted(found, key=lambda x: (-x["stock"], x["pharmacy_name"]))

    return {"in_group": True, "matches": matches}


def ensure_configured_admin(hash_password_fn) -> None:
    """ADMIN_EMAIL ve ADMIN_PASSWORD tanımlıysa sabit yönetici hesabını her açılışta garanti eder."""
    admin_email = (settings.ADMIN_EMAIL or "").strip().lower()
    admin_password = settings.ADMIN_PASSWORD or ""
    if not admin_email or not admin_password:
        return

    now = datetime.utcnow().isoformat()
    pw_hash = hash_password_fn(admin_password)

    with get_connection() as conn:
        existing = conn.execute(
            "SELECT id, pharmacy_id FROM users WHERE email = ?",
            (admin_email,),
        ).fetchone()
        if existing:
            conn.execute(
                "UPDATE users SET role = 'admin', is_active = 1, password_hash = ? WHERE id = ?",
                (pw_hash, existing["id"]),
            )
            conn.execute(
                "UPDATE pharmacies SET plan = 'pro', is_active = 1, trial_ends_at = NULL WHERE id = ?",
                (existing["pharmacy_id"],),
            )
        else:
            pharmacy_id = str(uuid.uuid4())
            user_id = str(uuid.uuid4())
            conn.execute(
                """
                INSERT INTO pharmacies (id, name, gln_number, plan, is_active, trial_ends_at, created_at)
                VALUES (?, ?, NULL, 'pro', 1, NULL, ?)
                """,
                (pharmacy_id, settings.ADMIN_PHARMACY_NAME, now),
            )
            conn.execute(
                """
                INSERT INTO users (id, pharmacy_id, full_name, email, password_hash, role, is_active, created_at)
                VALUES (?, ?, ?, ?, ?, 'admin', 1, ?)
                """,
                (user_id, pharmacy_id, settings.ADMIN_FULL_NAME, admin_email, pw_hash, now),
            )
        conn.commit()


def make_product_item_key(barcode: str, product_name: str) -> str:
    b = (barcode or "-").strip().lower()
    if b and b != "-":
        return f"bc:{b}"
    n = " ".join((product_name or "").strip().lower().split())
    return f"nm:{n}"


def list_ignored_products(pharmacy_id: str) -> List[dict]:
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT item_key, barcode, product_name, created_at
            FROM pharmacy_ignored_products
            WHERE pharmacy_id = ?
            ORDER BY product_name ASC
            """,
            (pharmacy_id,),
        ).fetchall()
    return [
        {
            "item_key": r["item_key"],
            "barcode": r["barcode"],
            "product_name": r["product_name"],
            "created_at": r["created_at"],
        }
        for r in rows
    ]


def get_ignored_item_keys(pharmacy_id: str) -> set:
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT item_key FROM pharmacy_ignored_products WHERE pharmacy_id = ?",
            (pharmacy_id,),
        ).fetchall()
    return {r["item_key"] for r in rows}


def add_ignored_product(pharmacy_id: str, barcode: str, product_name: str) -> dict:
    clean_bc = (barcode or "-").strip() or "-"
    clean_name = (product_name or "").strip()
    if not clean_name:
        raise ValueError("Ürün adı boş olamaz.")
    item_key = make_product_item_key(clean_bc, clean_name)
    now = datetime.utcnow().isoformat()
    with get_connection() as conn:
        conn.execute(
            "DELETE FROM pharmacy_ignored_products WHERE pharmacy_id = ? AND item_key = ?",
            (pharmacy_id, item_key),
        )
        conn.execute(
            """
            INSERT INTO pharmacy_ignored_products (pharmacy_id, item_key, barcode, product_name, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (pharmacy_id, item_key, clean_bc, clean_name, now),
        )
        conn.commit()
    return {
        "item_key": item_key,
        "barcode": clean_bc,
        "product_name": clean_name,
        "created_at": now,
    }


def remove_ignored_product(pharmacy_id: str, item_key: str) -> bool:
    with get_connection() as conn:
        cur = conn.execute(
            "DELETE FROM pharmacy_ignored_products WHERE pharmacy_id = ? AND item_key = ?",
            (pharmacy_id, item_key),
        )
        conn.commit()
        return (cur.rowcount or 0) > 0


def list_out_of_stock_items(pharmacy_id: str) -> List[dict]:
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT item_key, barcode, product_name, created_at
            FROM pharmacy_out_of_stock_list
            WHERE pharmacy_id = ?
            ORDER BY created_at DESC, product_name ASC
            """,
            (pharmacy_id,),
        ).fetchall()
    return [
        {
            "item_key": r["item_key"],
            "barcode": r["barcode"],
            "product_name": r["product_name"],
            "created_at": r["created_at"],
        }
        for r in rows
    ]


def add_out_of_stock_item(pharmacy_id: str, barcode: str, product_name: str) -> dict:
    clean_bc = (barcode or "-").strip() or "-"
    clean_name = (product_name or "").strip()
    if not clean_name:
        raise ValueError("Ürün adı boş olamaz.")
    item_key = make_product_item_key(clean_bc, clean_name)
    now = datetime.utcnow().isoformat()
    with get_connection() as conn:
        conn.execute(
            "DELETE FROM pharmacy_out_of_stock_list WHERE pharmacy_id = ? AND item_key = ?",
            (pharmacy_id, item_key),
        )
        conn.execute(
            """
            INSERT INTO pharmacy_out_of_stock_list (pharmacy_id, item_key, barcode, product_name, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (pharmacy_id, item_key, clean_bc, clean_name, now),
        )
        conn.commit()
    return {
        "item_key": item_key,
        "barcode": clean_bc,
        "product_name": clean_name,
        "created_at": now,
    }


def remove_out_of_stock_item(pharmacy_id: str, item_key: str) -> bool:
    with get_connection() as conn:
        cur = conn.execute(
            "DELETE FROM pharmacy_out_of_stock_list WHERE pharmacy_id = ? AND item_key = ?",
            (pharmacy_id, item_key),
        )
        conn.commit()
        return (cur.rowcount or 0) > 0


def record_daily_stock_history(pharmacy_id: str, zero_items: list, low_items: list) -> None:
    now = datetime.utcnow().isoformat()
    with get_connection() as conn:
        for item in zero_items:
            bc = (getattr(item, "barcode", None) or item.get("barcode") if isinstance(item, dict) else getattr(item, "barcode", "-")) or "-"
            name = (item.get("product_name") if isinstance(item, dict) else getattr(item, "product_name", "")) or ""
            if not name:
                continue
            key = make_product_item_key(bc, name)
            existing = conn.execute(
                """
                SELECT zero_hit_count, low_hit_count, total_seen_count
                FROM pharmacy_stock_history
                WHERE pharmacy_id = ? AND item_key = ?
                """,
                (pharmacy_id, key),
            ).fetchone()
            if existing:
                conn.execute(
                    """
                    UPDATE pharmacy_stock_history
                    SET zero_hit_count = ?, total_seen_count = ?, last_stock = 0, last_seen_at = ?, barcode = ?, product_name = ?
                    WHERE pharmacy_id = ? AND item_key = ?
                    """,
                    (
                        int(existing["zero_hit_count"]) + 1,
                        int(existing["total_seen_count"]) + 1,
                        now,
                        bc,
                        name,
                        pharmacy_id,
                        key,
                    ),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO pharmacy_stock_history
                        (pharmacy_id, item_key, barcode, product_name, zero_hit_count, low_hit_count, total_seen_count, last_stock, last_seen_at)
                    VALUES (?, ?, ?, ?, 1, 0, 1, 0, ?)
                    """,
                    (pharmacy_id, key, bc, name, now),
                )

        for item in low_items:
            bc = (item.get("barcode") if isinstance(item, dict) else getattr(item, "barcode", "-")) or "-"
            name = (item.get("product_name") if isinstance(item, dict) else getattr(item, "product_name", "")) or ""
            st = float((item.get("stock") if isinstance(item, dict) else getattr(item, "stock", 0)) or 0)
            if not name:
                continue
            key = make_product_item_key(bc, name)
            existing = conn.execute(
                """
                SELECT zero_hit_count, low_hit_count, total_seen_count
                FROM pharmacy_stock_history
                WHERE pharmacy_id = ? AND item_key = ?
                """,
                (pharmacy_id, key),
            ).fetchone()
            if existing:
                conn.execute(
                    """
                    UPDATE pharmacy_stock_history
                    SET low_hit_count = ?, total_seen_count = ?, last_stock = ?, last_seen_at = ?, barcode = ?, product_name = ?
                    WHERE pharmacy_id = ? AND item_key = ?
                    """,
                    (
                        int(existing["low_hit_count"]) + 1,
                        int(existing["total_seen_count"]) + 1,
                        st,
                        now,
                        bc,
                        name,
                        pharmacy_id,
                        key,
                    ),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO pharmacy_stock_history
                        (pharmacy_id, item_key, barcode, product_name, zero_hit_count, low_hit_count, total_seen_count, last_stock, last_seen_at)
                    VALUES (?, ?, ?, ?, 0, 1, 1, ?, ?)
                    """,
                    (pharmacy_id, key, bc, name, st, now),
                )
        conn.commit()


def list_threshold_suggestions(pharmacy_id: str, default_threshold: int = 3) -> List[dict]:
    ignored_keys = get_ignored_item_keys(pharmacy_id)
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT item_key, barcode, product_name, zero_hit_count, low_hit_count,
                   total_seen_count, last_stock, last_seen_at, custom_min_threshold
            FROM pharmacy_stock_history
            WHERE pharmacy_id = ? AND dismissed_at IS NULL
            ORDER BY zero_hit_count DESC, low_hit_count DESC, product_name ASC
            """,
            (pharmacy_id,),
        ).fetchall()

    suggestions = []
    for r in rows:
        if r["item_key"] in ignored_keys:
            continue
        z = int(r["zero_hit_count"] or 0)
        lo = int(r["low_hit_count"] or 0)
        total = int(r["total_seen_count"] or 0)
        if z < 2 and (z + lo) < 3:
            continue
        current_min = int(r["custom_min_threshold"]) if r["custom_min_threshold"] is not None else int(default_threshold)
        suggested = min(25, max(current_min + 2, current_min + z * 2 + lo))
        if suggested <= current_min:
            continue

        parts = []
        if z > 0:
            parts.append(f"{z} kez sıfır")
        if lo > 0:
            parts.append(f"{lo} kez azalan")
        reason = f"Son {total} kontrolde " + ", ".join(parts)

        suggestions.append(
            {
                "item_key": r["item_key"],
                "barcode": r["barcode"],
                "product_name": r["product_name"],
                "zero_hit_count": z,
                "low_hit_count": lo,
                "total_seen_count": total,
                "current_threshold": current_min,
                "suggested_threshold": suggested,
                "reason": reason,
                "last_seen_at": r["last_seen_at"],
            }
        )
    return suggestions


def set_custom_min_threshold(pharmacy_id: str, item_key: str, threshold: int) -> bool:
    with get_connection() as conn:
        cur = conn.execute(
            """
            UPDATE pharmacy_stock_history
            SET custom_min_threshold = ?, dismissed_at = NULL
            WHERE pharmacy_id = ? AND item_key = ?
            """,
            (int(threshold), pharmacy_id, item_key),
        )
        conn.commit()
        return (cur.rowcount or 0) > 0


def dismiss_threshold_suggestion(pharmacy_id: str, item_key: str) -> bool:
    now = datetime.utcnow().isoformat()
    with get_connection() as conn:
        cur = conn.execute(
            """
            UPDATE pharmacy_stock_history
            SET dismissed_at = ?
            WHERE pharmacy_id = ? AND item_key = ?
            """,
            (now, pharmacy_id, item_key),
        )
        conn.commit()
        return (cur.rowcount or 0) > 0


def save_hike_simulation(pharmacy_id: str, payload_json: str) -> str:
    now = datetime.utcnow().isoformat()
    with get_connection() as conn:
        conn.execute("DELETE FROM pharmacy_hike_simulations WHERE pharmacy_id = ?", (pharmacy_id,))
        conn.execute(
            """
            INSERT INTO pharmacy_hike_simulations (pharmacy_id, payload_json, updated_at)
            VALUES (?, ?, ?)
            """,
            (pharmacy_id, payload_json, now),
        )
        conn.commit()
    return now


def get_hike_simulation(pharmacy_id: str) -> Optional[dict]:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT payload_json, updated_at FROM pharmacy_hike_simulations WHERE pharmacy_id = ?",
            (pharmacy_id,),
        ).fetchone()
    if not row:
        return None
    return {"payload_json": row["payload_json"], "updated_at": row["updated_at"]}


def delete_hike_simulation(pharmacy_id: str) -> bool:
    with get_connection() as conn:
        cur = conn.execute(
            "DELETE FROM pharmacy_hike_simulations WHERE pharmacy_id = ?",
            (pharmacy_id,),
        )
        conn.commit()
        return (cur.rowcount or 0) > 0


def get_saved_monthly_sales_map(pharmacy_id: str) -> dict:
    """Eczanenin kayıtlı aylık ortalama satış hızlarını döndürür."""
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT item_key, barcode, monthly_avg_sales
            FROM pharmacy_stock_snapshot
            WHERE pharmacy_id = ? AND monthly_avg_sales IS NOT NULL
            """,
            (pharmacy_id,),
        ).fetchall()
    mapping = {}
    for r in rows:
        try:
            val = float(r["monthly_avg_sales"])
        except Exception:
            continue
        ik = str(r["item_key"] or "").strip()
        bc = str(r["barcode"] or "").strip().lower()
        if ik:
            mapping[ik] = val
        if bc and bc != "-":
            mapping[f"b:{bc}"] = val
    return mapping


def update_user_and_pharmacy_profile(
    user_id: str,
    pharmacy_id: str,
    pharmacy_name: str,
    full_name: str,
    gln_number: Optional[str] = None,
) -> Optional[dict]:
    clean_pharmacy = pharmacy_name.strip()
    clean_name = full_name.strip()
    clean_gln = (gln_number or "").strip() or None
    with get_connection() as conn:
        conn.execute(
            "UPDATE pharmacies SET name = ?, gln_number = ? WHERE id = ?",
            (clean_pharmacy, clean_gln, pharmacy_id),
        )
        conn.execute(
            "UPDATE users SET full_name = ? WHERE id = ?",
            (clean_name, user_id),
        )
        conn.commit()
    return get_user_by_id(user_id)


def get_user_password_hash(user_id: str) -> Optional[str]:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT password_hash FROM users WHERE id = ? AND is_active = 1",
            (user_id,),
        ).fetchone()
    return row["password_hash"] if row else None


def update_user_email(user_id: str, new_email: str) -> bool:
    cleaned = new_email.strip().lower()
    with get_connection() as conn:
        existing = conn.execute(
            "SELECT id FROM users WHERE LOWER(email) = ? AND id != ?",
            (cleaned, user_id),
        ).fetchone()
        if existing:
            raise ValueError("Bu e-posta adresi başka bir hesap tarafından kullanılıyor.")
        cur = conn.execute(
            "UPDATE users SET email = ? WHERE id = ? AND is_active = 1",
            (cleaned, user_id),
        )
        conn.commit()
    return cur.rowcount > 0


def update_user_password(user_id: str, new_password_hash: str) -> bool:
    with get_connection() as conn:
        cur = conn.execute(
            "UPDATE users SET password_hash = ? WHERE id = ? AND is_active = 1",
            (new_password_hash, user_id),
        )
        conn.commit()
    return cur.rowcount > 0


def save_seasonal_analysis(pharmacy_id: str, payload_json: str) -> str:
    now = datetime.now(timezone.utc).isoformat()
    with get_connection() as conn:
        conn.execute("DELETE FROM pharmacy_seasonal_analysis WHERE pharmacy_id = ?", (pharmacy_id,))
        conn.execute(
            """
            INSERT INTO pharmacy_seasonal_analysis (pharmacy_id, payload_json, updated_at)
            VALUES (?, ?, ?)
            """,
            (pharmacy_id, payload_json, now),
        )
        conn.commit()
    return now


def get_seasonal_analysis(pharmacy_id: str) -> Optional[dict]:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT payload_json, updated_at FROM pharmacy_seasonal_analysis WHERE pharmacy_id = ?",
            (pharmacy_id,),
        ).fetchone()
    if not row:
        return None
    return {"payload_json": row["payload_json"], "updated_at": row["updated_at"]}


def delete_seasonal_analysis(pharmacy_id: str) -> bool:
    with get_connection() as conn:
        cur = conn.execute(
            "DELETE FROM pharmacy_seasonal_analysis WHERE pharmacy_id = ?",
            (pharmacy_id,),
        )
        conn.commit()
    return cur.rowcount > 0


def save_pharmacy_sales_history(
    pharmacy_id: str,
    rows: List[tuple],
    meta: dict,
    replace: bool = False,
) -> dict:
    """Eczanenin 1-2 yıllık tarihli satış hareketini kalıcı olarak kaydeder (SQLite + PostgreSQL)."""
    now = datetime.utcnow().isoformat()
    with get_connection() as conn:
        if replace:
            conn.execute("DELETE FROM pharmacy_monthly_sales WHERE pharmacy_id = ?", (pharmacy_id,))

        payload = [
            (pharmacy_id, item_key, ym, bc, pname, season, float(qty), now)
            for (item_key, ym, bc, pname, season, qty) in rows
        ]
        if payload:
            conn.executemany(
                """
                INSERT INTO pharmacy_monthly_sales
                    (pharmacy_id, item_key, year_month, barcode, product_name, season, qty_sold, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(pharmacy_id, item_key, year_month) DO UPDATE SET
                    barcode = excluded.barcode,
                    product_name = excluded.product_name,
                    season = excluded.season,
                    qty_sold = excluded.qty_sold,
                    updated_at = excluded.updated_at
                """,
                payload,
            )

        # Kayıt sonrası gerçek kapsanan aralık/sayıları hesapla
        ym_rows = conn.execute(
            """
            SELECT MIN(year_month) AS min_ym, MAX(year_month) AS max_ym,
                   COUNT(DISTINCT year_month) AS m_cnt,
                   COUNT(DISTINCT item_key) AS p_cnt,
                   COALESCE(SUM(qty_sold), 0) AS total_qty
            FROM pharmacy_monthly_sales
            WHERE pharmacy_id = ?
            """,
            (pharmacy_id,),
        ).fetchone()

        months_count = int(ym_rows["m_cnt"]) if ym_rows and ym_rows["m_cnt"] is not None else int(meta.get("months_count", 0))
        unique_products = int(ym_rows["p_cnt"]) if ym_rows and ym_rows["p_cnt"] is not None else int(meta.get("unique_products", 0))
        total_units = round(float(ym_rows["total_qty"]), 2) if ym_rows and ym_rows["total_qty"] is not None else float(meta.get("total_units", 0.0))

        # Mevcut meta ile tarih aralığını genişlet (replace=False ise)
        prev_meta = None if replace else conn.execute(
            "SELECT min_date, max_date, covered_days, has_second_year FROM pharmacy_sales_history_meta WHERE pharmacy_id = ?",
            (pharmacy_id,),
        ).fetchone()

        min_date = meta["min_date"]
        max_date = meta["max_date"]
        if prev_meta:
            if prev_meta["min_date"] and prev_meta["min_date"] < min_date:
                min_date = prev_meta["min_date"]
            if prev_meta["max_date"] and prev_meta["max_date"] > max_date:
                max_date = prev_meta["max_date"]

        try:
            d1 = datetime.fromisoformat(min_date).date()
            d2 = datetime.fromisoformat(max_date).date()
            covered_days = (d2 - d1).days + 1
        except Exception:
            covered_days = int(meta.get("covered_days", 0))

        has_second = 1 if (
            meta.get("has_second_year")
            or months_count >= 22
            or covered_days >= 650
            or (prev_meta and int(prev_meta["has_second_year"] or 0) == 1)
        ) else 0

        conn.execute(
            """
            INSERT INTO pharmacy_sales_history_meta
                (pharmacy_id, min_date, max_date, covered_days, months_count, unique_products, total_units, has_second_year, last_filename, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(pharmacy_id) DO UPDATE SET
                min_date = excluded.min_date,
                max_date = excluded.max_date,
                covered_days = excluded.covered_days,
                months_count = excluded.months_count,
                unique_products = excluded.unique_products,
                total_units = excluded.total_units,
                has_second_year = excluded.has_second_year,
                last_filename = excluded.last_filename,
                updated_at = excluded.updated_at
            """,
            (
                pharmacy_id,
                min_date,
                max_date,
                covered_days,
                months_count,
                unique_products,
                total_units,
                has_second,
                meta.get("last_filename", ""),
                now,
            ),
        )
        conn.commit()

    return get_pharmacy_sales_history_meta(pharmacy_id)


def get_pharmacy_sales_history_meta(pharmacy_id: str) -> dict:
    """Eczanenin yıllık satış hafızası durumunu döndürür."""
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT min_date, max_date, covered_days, months_count, unique_products,
                   total_units, has_second_year, last_filename, updated_at
            FROM pharmacy_sales_history_meta
            WHERE pharmacy_id = ?
            """,
            (pharmacy_id,),
        ).fetchone()
    if not row:
        return {
            "is_ready": False,
            "min_date": None,
            "max_date": None,
            "covered_days": 0,
            "months_count": 0,
            "unique_products": 0,
            "total_units": 0.0,
            "has_second_year": False,
            "last_filename": None,
            "updated_at": None,
        }
    covered_days = int(row["covered_days"] or 0)
    months_count = int(row["months_count"] or 0)
    return {
        "is_ready": covered_days >= 330 or months_count >= 12,
        "min_date": row["min_date"],
        "max_date": row["max_date"],
        "covered_days": covered_days,
        "months_count": months_count,
        "unique_products": int(row["unique_products"] or 0),
        "total_units": round(float(row["total_units"] or 0.0), 2),
        "has_second_year": bool(row["has_second_year"]),
        "last_filename": row["last_filename"],
        "updated_at": row["updated_at"],
    }


def delete_pharmacy_sales_history(pharmacy_id: str) -> bool:
    with get_connection() as conn:
        c1 = conn.execute("DELETE FROM pharmacy_monthly_sales WHERE pharmacy_id = ?", (pharmacy_id,))
        c2 = conn.execute("DELETE FROM pharmacy_sales_history_meta WHERE pharmacy_id = ?", (pharmacy_id,))
        conn.commit()
    return (c1.rowcount or 0) > 0 or (c2.rowcount or 0) > 0


def get_annual_sales_velocity_map(pharmacy_id: str) -> dict:
    """Yıllık satış hafızasından ürün bazlı aylık ortalama satış hızı haritası döndürür."""
    with get_connection() as conn:
        meta_row = conn.execute(
            "SELECT months_count FROM pharmacy_sales_history_meta WHERE pharmacy_id = ?",
            (pharmacy_id,),
        ).fetchone()
        if not meta_row:
            return {}
        total_months = max(1.0, float(meta_row["months_count"] or 12))
        rows = conn.execute(
            """
            SELECT item_key, barcode, SUM(qty_sold) AS total_qty
            FROM pharmacy_monthly_sales
            WHERE pharmacy_id = ?
            GROUP BY item_key, barcode
            """,
            (pharmacy_id,),
        ).fetchall()

    out = {}
    for r in rows:
        monthly_avg = round(float(r["total_qty"] or 0.0) / total_months, 2)
        ik = r["item_key"]
        if ik:
            out[ik] = monthly_avg
        bc = (r["barcode"] or "").strip().lower()
        if bc and bc != "-":
            out[f"b:{bc}"] = monthly_avg
    return out


def get_annual_sales_summary(
    pharmacy_id: str,
    season_filter: str = "",
    query: str = "",
    ratio_threshold: float = 1.5,
    limit: int = 300,
) -> dict:
    """
    Eczanenin 1-2 yıllık tarihli satış hafızasından:
    - 4 mevsimlik aylık ortalama kırılımı (winter, spring, summer, autumn)
    - 12 aylık mevsimsel profil (Oca..Ara ortalamaları)
    - Zirve mevsim, zirve ay ve mevsimsellik oranı
    - Barkod / ürün adı araması ve mevsim filtresi
    üretir.
    """
    from app.services.barcode_catalog import normalize_product_name, resolve_product_info
    from app.services.sales_history_parser import MONTH_SHORT_TR, SEASON_LABELS

    meta = get_pharmacy_sales_history_meta(pharmacy_id)
    if not meta["is_ready"] and meta["months_count"] == 0:
        return {"meta": meta, "summary": None, "items": []}

    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT item_key, year_month, barcode, product_name, season, qty_sold
            FROM pharmacy_monthly_sales
            WHERE pharmacy_id = ?
            """,
            (pharmacy_id,),
        ).fetchall()

    if not rows:
        return {"meta": meta, "summary": None, "items": []}

    # Her mevsimde ve her takvim ayında (1..12) kaç farklı YYYY-MM dönemi var?
    season_months_seen = {"winter": set(), "spring": set(), "summer": set(), "autumn": set()}
    cal_month_seen = {m: set() for m in range(1, 13)}
    all_yms = set()
    by_item = {}

    for r in rows:
        ym = r["year_month"]
        all_yms.add(ym)
        try:
            cal_m = int(ym.split("-")[1])
        except Exception:
            cal_m = 1
        s_key = r["season"]
        if s_key in season_months_seen:
            season_months_seen[s_key].add(ym)
        if 1 <= cal_m <= 12:
            cal_month_seen[cal_m].add(ym)

        ik = r["item_key"]
        raw_bc = (r["barcode"] or "").strip()
        pn = r["product_name"] or ""
        if ik not in by_item:
            resolved_bc, clean_pn = resolve_product_info(pn, raw_bc)
            bc = resolved_bc or "-"
            pn = clean_pn or pn
            by_item[ik] = {
                "item_key": ik,
                "barcode": bc,
                "product_name": pn,
                "season_totals": {"winter": 0.0, "spring": 0.0, "summer": 0.0, "autumn": 0.0},
                "month_totals": {m: 0.0 for m in range(1, 13)},
                "total_sold": 0.0,
            }
        qty = float(r["qty_sold"] or 0.0)
        if s_key in by_item[ik]["season_totals"]:
            by_item[ik]["season_totals"][s_key] += qty
        if 1 <= cal_m <= 12:
            by_item[ik]["month_totals"][cal_m] += qty
        by_item[ik]["total_sold"] += qty

    total_months_denom = max(1, len(all_yms))
    season_denoms = {s: max(1, len(ms)) for s, ms in season_months_seen.items()}
    cal_denoms = {m: max(1, len(ms)) for m, ms in cal_month_seen.items()}

    q_norm = normalize_product_name(query)
    s_filter = (season_filter or "").strip().lower()

    counts = {"winter": 0, "spring": 0, "summer": 0, "autumn": 0, "stable": 0}
    items = []
    # Genel eczane toplamı ay ay
    pharmacy_monthly_totals = {m: 0.0 for m in range(1, 13)}

    for entry in by_item.values():
        bc = entry["barcode"]
        pn = entry["product_name"]
        for m in range(1, 13):
            pharmacy_monthly_totals[m] += entry["month_totals"][m] / cal_denoms[m]

        s_avgs = {
            s: round(entry["season_totals"][s] / season_denoms[s], 2)
            for s in ("winter", "spring", "summer", "autumn")
        }
        monthly_profile = {
            str(m): round(entry["month_totals"][m] / cal_denoms[m], 2)
            for m in range(1, 13)
        }
        annual_monthly_avg = round(entry["total_sold"] / total_months_denom, 2)

        present_seasons = [(s, s_avgs[s]) for s in ("winter", "spring", "summer", "autumn") if len(season_months_seen[s]) > 0]
        peak_season, peak_val = max(present_seasons, key=lambda x: x[1]) if present_seasons else ("winter", 0.0)
        min_val = min(v for _, v in present_seasons) if present_seasons else 0.0
        ratio = round(peak_val / max(min_val, 0.25), 2)

        if ratio >= ratio_threshold and peak_val >= 1.0:
            season_key = peak_season
            season_tag = SEASON_LABELS[peak_season]
            is_seasonal = True
            counts[peak_season] += 1
        else:
            season_key = "stable"
            season_tag = "Düzenli"
            is_seasonal = False
            counts["stable"] += 1

        peak_month_num = max(range(1, 13), key=lambda m: entry["month_totals"][m] / cal_denoms[m])
        peak_month_label = MONTH_SHORT_TR[peak_month_num]

        if s_filter and s_filter != "all" and season_key != s_filter:
            continue
        if q_norm:
            pn_norm = normalize_product_name(pn)
            if q_norm not in bc.casefold() and q_norm not in pn_norm:
                continue

        items.append(
            {
                "barcode": bc,
                "product_name": pn,
                "total_sold": round(entry["total_sold"], 1),
                "monthly_avg": annual_monthly_avg,
                "winter_avg": s_avgs["winter"],
                "spring_avg": s_avgs["spring"],
                "summer_avg": s_avgs["summer"],
                "autumn_avg": s_avgs["autumn"],
                "peak_season": season_key,
                "season_tag": season_tag,
                "is_seasonal": is_seasonal,
                "season_ratio": ratio,
                "peak_month": peak_month_label,
                "monthly_profile": monthly_profile,
            }
        )

    items.sort(key=lambda x: (-x["total_sold"], x["product_name"].casefold()))

    return {
        "meta": meta,
        "summary": {
            "total_products": len(by_item),
            "winter_count": counts["winter"],
            "spring_count": counts["spring"],
            "summer_count": counts["summer"],
            "autumn_count": counts["autumn"],
            "stable_count": counts["stable"],
            "pharmacy_monthly_totals": [
                {"month": m, "label": MONTH_SHORT_TR[m], "avg_units": round(pharmacy_monthly_totals[m], 1)}
                for m in range(1, 13)
            ],
        },
        "items": items[:limit],
    }


def get_hike_history_source(pharmacy_id: str, target_months: Optional[List[int]] = None) -> dict:
    """
    Zam simülatörü için eczanenin yıllık satış hafızasını (pharmacy_monthly_sales)
    ve varsa güncel stok anlık görüntüsünü (pharmacy_stock_snapshot) döndürür.
    target_months verilirse (ör. [1, 2, 3]) o ayların geçmiş ortalama satışlarını hesaplar.
    """
    selected = sorted({int(m) for m in (target_months or []) if 1 <= int(m) <= 12})
    with get_connection() as conn:
        sales_rows = conn.execute(
            """
            SELECT item_key, year_month, barcode, product_name, qty_sold
            FROM pharmacy_monthly_sales
            WHERE pharmacy_id = ?
            """,
            (pharmacy_id,),
        ).fetchall()
        stock_rows = conn.execute(
            """
            SELECT item_key, barcode, product_name, stock
            FROM pharmacy_stock_snapshot
            WHERE pharmacy_id = ?
            """,
            (pharmacy_id,),
        ).fetchall()

    import re as _re
    from app.services.barcode_catalog import normalize_product_name as _cat_norm
    from app.services.excel_parser import _clean_barcode, _normalize_header

    stock_map: dict = {}
    for sr in stock_rows:
        try:
            st = float(sr["stock"])
        except Exception:
            continue
        ik = str(sr["item_key"] or "").strip()
        bc = _clean_barcode(sr["barcode"]) if sr["barcode"] else ""
        bc_digits = _re.sub(r"\D+", "", bc).lstrip("0") if bc else ""
        pn_raw = str(sr["product_name"] or "").strip()
        pn_norm = _normalize_header(pn_raw) if pn_raw else ""
        pn_cat = _cat_norm(pn_raw) if pn_raw else ""
        if ik:
            stock_map[ik] = st
        if bc and bc != "-":
            stock_map[f"b:{bc.lower()}"] = st
        if bc_digits and len(bc_digits) >= 5:
            stock_map[f"d:{bc_digits}"] = st
        if pn_norm:
            stock_map[f"n:{pn_norm}"] = st
        if pn_cat:
            stock_map[f"c:{pn_cat}"] = st

    if not sales_rows:
        return {
            "has_history": False,
            "items": {},
            "stock_map": stock_map,
            "months_count": 0,
            "target_months": selected,
            "effective_days": max(30, len(selected) * 30) if selected else 30,
        }

    # (item_key, month_num) bazında çok yıllı ortalama
    grouped: dict = {}
    all_year_months = set()
    for r in sales_rows:
        ym = str(r["year_month"] or "")
        if len(ym) < 7 or "-" not in ym:
            continue
        try:
            m_num = int(ym[5:7])
            qty = float(r["qty_sold"] or 0.0)
        except Exception:
            continue
        if not (1 <= m_num <= 12) or qty <= 0:
            continue
        all_year_months.add(ym)
        ik = str(r["item_key"] or "").strip()
        if not ik:
            continue
        if ik not in grouped:
            grouped[ik] = {
                "item_key": ik,
                "barcode": str(r["barcode"] or "-").strip() or "-",
                "product_name": str(r["product_name"] or "").strip(),
                "month_sums": {},
                "month_years": {},
            }
        g = grouped[ik]
        if g["barcode"] == "-" and str(r["barcode"] or "-") != "-":
            g["barcode"] = str(r["barcode"]).strip()
        if not g["product_name"] and str(r["product_name"] or "").strip():
            g["product_name"] = str(r["product_name"]).strip()
        g["month_sums"][m_num] = g["month_sums"].get(m_num, 0.0) + qty
        g["month_years"].setdefault(m_num, set()).add(ym)

    months_seen_nums = {int(ym[5:7]) for ym in all_year_months if len(ym) >= 7}
    if selected:
        effective_months = len(selected)
        effective_days = effective_months * 30
    else:
        effective_months = max(1, len(months_seen_nums))
        effective_days = effective_months * 30

    items_map: dict = {}
    for ik, g in grouped.items():
        if selected:
            sold_val = sum(
                g["month_sums"][m] / max(1, len(g["month_years"].get(m, ())))
                for m in selected
                if m in g["month_sums"]
            )
        else:
            sold_val = sum(
                g["month_sums"][m] / max(1, len(g["month_years"].get(m, ())))
                for m in g["month_sums"]
            )
        if sold_val <= 0:
            continue
        bc = g["barcode"]
        bc_clean = _clean_barcode(bc) if bc and bc != "-" else ""
        bc_digits = _re.sub(r"\D+", "", bc_clean).lstrip("0") if bc_clean else ""
        pn_raw = str(g["product_name"] or "").strip()
        pn_norm = _normalize_header(pn_raw) if pn_raw else ""
        pn_cat = _cat_norm(pn_raw) if pn_raw else ""
        stock_val = stock_map.get(ik)
        if stock_val is None and bc_clean and bc_clean != "-":
            stock_val = stock_map.get(f"b:{bc_clean.lower()}")
        if stock_val is None and bc_digits and len(bc_digits) >= 5:
            stock_val = stock_map.get(f"d:{bc_digits}")
        if stock_val is None and pn_norm:
            stock_val = stock_map.get(f"n:{pn_norm}")
        if stock_val is None and pn_cat:
            stock_val = stock_map.get(f"c:{pn_cat}")
        entry = {
            "item_key": ik,
            "barcode": bc,
            "product_name": g["product_name"] or bc,
            "period_sold": round(sold_val, 2),
            "current_stock": stock_val,
        }
        items_map[ik] = entry
        if bc and bc != "-":
            items_map[f"b:{bc.lower()}"] = entry

    return {
        "has_history": True,
        "items": items_map,
        "unique_items": list({id(v): v for v in items_map.values()}.values()),
        "stock_map": stock_map,
        "stock_rows_count": len(stock_rows),
        "months_count": len(all_year_months),
        "target_months": selected,
        "effective_days": effective_days,
    }

def get_preseason_history_source(pharmacy_id: str) -> dict:
    """
    Sezon Öncesi Yatırım Fırsatları için eczanenin 12 aylık satış hafızasını
    (aylık ortalama profiller) ve Kardeş Eczaneler güncel stok anlık görüntüsünü döndürür.
    """
    with get_connection() as conn:
        sales_rows = conn.execute(
            """
            SELECT item_key, year_month, barcode, product_name, qty_sold
            FROM pharmacy_monthly_sales
            WHERE pharmacy_id = ?
            """,
            (pharmacy_id,),
        ).fetchall()
        stock_rows = conn.execute(
            """
            SELECT item_key, barcode, product_name, stock
            FROM pharmacy_stock_snapshot
            WHERE pharmacy_id = ?
            """,
            (pharmacy_id,),
        ).fetchall()

    import re as _re
    from app.services.barcode_catalog import normalize_product_name as _cat_norm
    from app.services.excel_parser import _clean_barcode, _normalize_header

    stock_map: dict = {}
    for sr in stock_rows:
        try:
            st = float(sr["stock"])
        except Exception:
            continue
        ik = str(sr["item_key"] or "").strip()
        bc = _clean_barcode(sr["barcode"]) if sr["barcode"] else ""
        bc_digits = _re.sub(r"\D+", "", bc).lstrip("0") if bc else ""
        pn_raw = str(sr["product_name"] or "").strip()
        pn_norm = _normalize_header(pn_raw) if pn_raw else ""
        pn_cat = _cat_norm(pn_raw) if pn_raw else ""
        if ik:
            stock_map[ik] = st
        if bc and bc != "-":
            stock_map[f"b:{bc.lower()}"] = st
        if bc_digits and len(bc_digits) >= 5:
            stock_map[f"d:{bc_digits}"] = st
        if pn_norm:
            stock_map[f"n:{pn_norm}"] = st
        if pn_cat:
            stock_map[f"c:{pn_cat}"] = st

    if not sales_rows:
        return {
            "has_history": False,
            "items": {},
            "stock_map": stock_map,
            "stock_rows_count": len(stock_rows),
            "months_seen": [],
        }

    grouped: dict = {}
    months_seen_set = set()
    for r in sales_rows:
        ym = str(r["year_month"] or "")
        if len(ym) < 7 or "-" not in ym:
            continue
        try:
            m_num = int(ym[5:7])
            qty = float(r["qty_sold"] or 0.0)
        except Exception:
            continue
        if not (1 <= m_num <= 12) or qty <= 0:
            continue
        months_seen_set.add(m_num)
        ik = str(r["item_key"] or "").strip()
        if not ik:
            continue
        if ik not in grouped:
            grouped[ik] = {
                "item_key": ik,
                "barcode": str(r["barcode"] or "-").strip() or "-",
                "product_name": str(r["product_name"] or "").strip(),
                "month_sums": {},
                "month_years": {},
            }
        g = grouped[ik]
        if g["barcode"] == "-" and str(r["barcode"] or "-") != "-":
            g["barcode"] = str(r["barcode"]).strip()
        if not g["product_name"] and str(r["product_name"] or "").strip():
            g["product_name"] = str(r["product_name"]).strip()
        g["month_sums"][m_num] = g["month_sums"].get(m_num, 0.0) + qty
        g["month_years"].setdefault(m_num, set()).add(ym)

    items_map: dict = {}
    for ik, g in grouped.items():
        monthly_avgs = {
            m: round(g["month_sums"][m] / max(1, len(g["month_years"].get(m, ()))), 3)
            for m in sorted(g["month_sums"].keys())
        }
        if not monthly_avgs:
            continue
        bc = g["barcode"]
        bc_digits = _re.sub(r"\D+", "", bc).lstrip("0") if bc and bc != "-" else ""
        pn_norm = _normalize_header(g["product_name"]) if g["product_name"] else ""
        pn_cat = _cat_norm(g["product_name"]) if g["product_name"] else ""
        st_val = None
        for k in (
            ik,
            f"b:{bc.lower()}" if bc and bc != "-" else "",
            f"d:{bc_digits}" if bc_digits and len(bc_digits) >= 5 else "",
            f"n:{pn_norm}" if pn_norm else "",
            f"c:{pn_cat}" if pn_cat else "",
        ):
            if k and k in stock_map:
                st_val = stock_map[k]
                break
        items_map[ik] = {
            "item_key": ik,
            "barcode": bc,
            "product_name": g["product_name"],
            "monthly_avgs": monthly_avgs,
            "current_stock": st_val,
        }

    return {
        "has_history": len(items_map) > 0,
        "items": items_map,
        "stock_map": stock_map,
        "stock_rows_count": len(stock_rows),
        "months_seen": sorted(months_seen_set),
    }

def get_dead_stock_source(pharmacy_id: str) -> dict:
    """
    Hareketsiz Stok (Ölü Sermaye) analizi için:
    - Eczanenin kendi güncel stok anlık görüntüsünü (pharmacy_stock_snapshot)
    - Yıllık satış hafızasını (pharmacy_monthly_sales)
    - Aynı Kardeş Eczaneler grubundaki diğer eczanelerin aylık satış talebini
    birleştirip döndürür.
    """
    with get_connection() as conn:
        stock_rows = conn.execute(
            """
            SELECT item_key, barcode, product_name, stock, monthly_avg_sales
            FROM pharmacy_stock_snapshot
            WHERE pharmacy_id = ?
            """,
            (pharmacy_id,),
        ).fetchall()
        sales_rows = conn.execute(
            """
            SELECT item_key, year_month, barcode, product_name, qty_sold
            FROM pharmacy_monthly_sales
            WHERE pharmacy_id = ?
            """,
            (pharmacy_id,),
        ).fetchall()
        sister_rows = conn.execute(
            """
            SELECT pss.item_key, pss.barcode, pss.product_name, pss.monthly_avg_sales
            FROM sister_group_members my_m
            JOIN sister_group_members other_m
              ON my_m.group_id = other_m.group_id
             AND other_m.pharmacy_id != ?
            JOIN pharmacy_stock_snapshot pss
              ON pss.pharmacy_id = other_m.pharmacy_id
            WHERE my_m.pharmacy_id = ?
              AND pss.monthly_avg_sales > 0
            """,
            (pharmacy_id, pharmacy_id),
        ).fetchall()

    import re as _re
    from app.services.barcode_catalog import normalize_product_name as _cat_norm
    from app.services.excel_parser import _clean_barcode, _normalize_header

    def _keys_for(item_key: str, barcode: str, product_name: str) -> List[str]:
        ik = str(item_key or "").strip()
        bc = _clean_barcode(barcode) if barcode else ""
        bc_digits = _re.sub(r"\D+", "", bc).lstrip("0") if bc else ""
        pn_raw = str(product_name or "").strip()
        pn_norm = _normalize_header(pn_raw) if pn_raw else ""
        pn_cat = _cat_norm(pn_raw) if pn_raw else ""
        keys = []
        if ik:
            keys.append(ik)
        if bc and bc != "-":
            keys.append(f"b:{bc.lower()}")
        if bc_digits and len(bc_digits) >= 5:
            keys.append(f"d:{bc_digits}")
        if pn_norm:
            keys.append(f"n:{pn_norm}")
        if pn_cat:
            keys.append(f"c:{pn_cat}")
        return keys

    # Kardeş eczane talep haritası (en yüksek/toplam aylık talep)
    sister_demand_map: dict = {}
    for sr in sister_rows:
        try:
            ms = float(sr["monthly_avg_sales"] or 0.0)
        except Exception:
            continue
        if ms <= 0:
            continue
        for k in _keys_for(sr["item_key"], sr["barcode"], sr["product_name"]):
            sister_demand_map[k] = max(sister_demand_map.get(k, 0.0), ms)

    # Satış hafızasını 5 anahtar üzerinden indeksle
    grouped_sales: dict = {}
    all_year_months = set()
    for r in sales_rows:
        ym = str(r["year_month"] or "")
        if len(ym) < 7 or "-" not in ym:
            continue
        try:
            m_num = int(ym[5:7])
            qty = float(r["qty_sold"] or 0.0)
        except Exception:
            continue
        if not (1 <= m_num <= 12) or qty <= 0:
            continue
        all_year_months.add(ym)
        ik = str(r["item_key"] or "").strip()
        if not ik:
            continue
        if ik not in grouped_sales:
            grouped_sales[ik] = {
                "item_key": ik,
                "barcode": str(r["barcode"] or "-").strip() or "-",
                "product_name": str(r["product_name"] or "").strip(),
                "ym_qty": {},
                "month_sums": {},
                "month_years": {},
            }
        g = grouped_sales[ik]
        g["ym_qty"][ym] = g["ym_qty"].get(ym, 0.0) + qty
        g["month_sums"][m_num] = g["month_sums"].get(m_num, 0.0) + qty
        g["month_years"].setdefault(m_num, set()).add(ym)

    sales_index: dict = {}
    for ik, g in grouped_sales.items():
        monthly_avgs = {
            m: g["month_sums"][m] / max(1, len(g["month_years"].get(m, ())))
            for m in g["month_sums"]
        }
        entry = {
            "ym_qty": g["ym_qty"],
            "monthly_avgs": monthly_avgs,
            "total_qty": sum(g["ym_qty"].values()),
        }
        for k in _keys_for(ik, g["barcode"], g["product_name"]):
            if k not in sales_index:
                sales_index[k] = entry

    stock_items: List[dict] = []
    for sr in stock_rows:
        try:
            st = float(sr["stock"])
        except Exception:
            continue
        ik = str(sr["item_key"] or "").strip()
        bc = _clean_barcode(sr["barcode"]) if sr["barcode"] else "-"
        pn = str(sr["product_name"] or "").strip()
        keys = _keys_for(ik, bc, pn)
        matched_sales = None
        for k in keys:
            if k in sales_index:
                matched_sales = sales_index[k]
                break
        sister_demand = 0.0
        for k in keys:
            if k in sister_demand_map:
                sister_demand = max(sister_demand, sister_demand_map[k])
        stock_items.append(
            {
                "item_key": ik,
                "barcode": bc if bc else "-",
                "product_name": pn,
                "current_stock": st,
                "snapshot_monthly_sales": float(sr["monthly_avg_sales"] or 0.0),
                "matched_sales": matched_sales,
                "sister_demand_monthly": round(sister_demand, 2),
            }
        )

    return {
        "has_stock_snapshot": len(stock_rows) > 0,
        "has_sales_history": len(all_year_months) > 0,
        "stock_rows_count": len(stock_rows),
        "all_year_months": sorted(all_year_months),
        "stock_items": stock_items,
    }



def _is_group_member(conn, group_id: str, pharmacy_id: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sister_group_members WHERE group_id = ? AND pharmacy_id = ?",
        (group_id, pharmacy_id),
    ).fetchone()
    return row is not None


def list_sister_group_notes(group_id: str, pharmacy_id: str, limit: int = 100) -> List[dict]:
    with get_connection() as conn:
        if not _is_group_member(conn, group_id, pharmacy_id):
            raise PermissionError("Bu grubun notlarını görme yetkiniz yok.")
        rows = conn.execute(
            """
            SELECT id, group_id, pharmacy_id, pharmacy_name, author_name, message, created_at
            FROM sister_group_notes
            WHERE group_id = ?
            ORDER BY created_at DESC
            LIMIT ?
            """,
            (group_id, int(limit)),
        ).fetchall()
    result = [
        {
            "id": r["id"],
            "group_id": r["group_id"],
            "pharmacy_id": r["pharmacy_id"],
            "pharmacy_name": r["pharmacy_name"],
            "author_name": r["author_name"],
            "message": r["message"],
            "created_at": r["created_at"],
            "is_mine": r["pharmacy_id"] == pharmacy_id,
        }
        for r in reversed(rows)
    ]
    return result


def add_sister_group_note(
    group_id: str,
    pharmacy_id: str,
    pharmacy_name: str,
    author_name: str,
    message: str,
) -> dict:
    clean_msg = (message or "").strip()
    if not clean_msg:
        raise ValueError("Mesaj boş olamaz.")
    if len(clean_msg) > 1000:
        raise ValueError("Mesaj en fazla 1000 karakter olabilir.")

    note_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()
    with get_connection() as conn:
        if not _is_group_member(conn, group_id, pharmacy_id):
            raise PermissionError("Bu gruba mesaj yazma yetkiniz yok.")
        conn.execute(
            """
            INSERT INTO sister_group_notes
                (id, group_id, pharmacy_id, pharmacy_name, author_name, message, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (note_id, group_id, pharmacy_id, (pharmacy_name or "").strip(), (author_name or "").strip(), clean_msg, now),
        )
        conn.commit()
    return {
        "id": note_id,
        "group_id": group_id,
        "pharmacy_id": pharmacy_id,
        "pharmacy_name": (pharmacy_name or "").strip(),
        "author_name": (author_name or "").strip(),
        "message": clean_msg,
        "created_at": now,
        "is_mine": True,
    }


def delete_sister_group_note(note_id: str, group_id: str, pharmacy_id: str) -> bool:
    with get_connection() as conn:
        if not _is_group_member(conn, group_id, pharmacy_id):
            raise PermissionError("Bu grubun notlarını düzenleme yetkiniz yok.")
        cur = conn.execute(
            "DELETE FROM sister_group_notes WHERE id = ? AND group_id = ? AND pharmacy_id = ?",
            (note_id, group_id, pharmacy_id),
        )
        conn.commit()
        return (cur.rowcount or 0) > 0


def delete_pharmacy_completely(pharmacy_id: str) -> dict:
    """Eczane hesabını ve bağlı TÜM verilerini tek transaction içinde kalıcı olarak siler."""
    with get_connection() as conn:
        ph = conn.execute("SELECT id, name FROM pharmacies WHERE id = ?", (pharmacy_id,)).fetchone()
        if not ph:
            raise LookupError("Eczane hesabı bulunamadı.")

        admin_row = conn.execute(
            "SELECT 1 FROM users WHERE pharmacy_id = ? AND role = 'admin' LIMIT 1",
            (pharmacy_id,),
        ).fetchone()
        if admin_row:
            raise ValueError("Yönetici hesabı silinemez.")

        deleted_counts = {}

        # Eczanenin notlarını ve grup üyeliklerini temizle
        deleted_counts["sister_group_notes"] = conn.execute(
            "DELETE FROM sister_group_notes WHERE pharmacy_id = ?", (pharmacy_id,)
        ).rowcount or 0
        deleted_counts["sister_group_note_reads"] = conn.execute(
            "DELETE FROM sister_group_note_reads WHERE pharmacy_id = ?", (pharmacy_id,)
        ).rowcount or 0
        deleted_counts["sister_group_members"] = conn.execute(
            "DELETE FROM sister_group_members WHERE pharmacy_id = ?", (pharmacy_id,)
        ).rowcount or 0

        # Bu eczanenin kurduğu grupları kontrol et: üye kaldıysa devret, boşsa grubu sil
        owned_groups = conn.execute(
            "SELECT id FROM sister_groups WHERE created_by_pharmacy_id = ?", (pharmacy_id,)
        ).fetchall()
        deleted_groups = 0
        for g in owned_groups:
            gid = g["id"]
            other = conn.execute(
                "SELECT pharmacy_id FROM sister_group_members WHERE group_id = ? LIMIT 1",
                (gid,),
            ).fetchone()
            if other:
                conn.execute(
                    "UPDATE sister_groups SET created_by_pharmacy_id = ? WHERE id = ?",
                    (other["pharmacy_id"], gid),
                )
            else:
                conn.execute("DELETE FROM sister_group_note_reads WHERE group_id = ?", (gid,))
                conn.execute("DELETE FROM sister_group_notes WHERE group_id = ?", (gid,))
                conn.execute("DELETE FROM sister_groups WHERE id = ?", (gid,))
                deleted_groups += 1
        deleted_counts["sister_groups_removed"] = deleted_groups

        # Diğer tüm eczane veri tabloları
        for tbl in (
            "pharmacy_stock_snapshot",
            "pharmacy_stock_memory_meta",
            "pharmacy_ignored_products",
            "pharmacy_out_of_stock_list",
            "pharmacy_hike_simulations",
            "pharmacy_seasonal_analysis",
            "pharmacy_stock_history",
            "pharmacy_monthly_sales",
            "pharmacy_sales_history_meta",
            "pharmacy_payments",
            "users",
        ):
            cur = conn.execute(f"DELETE FROM {tbl} WHERE pharmacy_id = ?", (pharmacy_id,))
            deleted_counts[tbl] = cur.rowcount or 0

        conn.execute("DELETE FROM pharmacies WHERE id = ?", (pharmacy_id,))
        conn.commit()

    return {
        "pharmacy_id": pharmacy_id,
        "pharmacy_name": ph["name"],
        "deleted_counts": deleted_counts,
    }


def mark_sister_group_notes_read(group_id: str, pharmacy_id: str) -> str:
    now = datetime.utcnow().isoformat()
    with get_connection() as conn:
        if not _is_group_member(conn, group_id, pharmacy_id):
            raise PermissionError("Bu gruba erişim yetkiniz yok.")
        conn.execute(
            """
            INSERT INTO sister_group_note_reads (group_id, pharmacy_id, last_read_at)
            VALUES (?, ?, ?)
            ON CONFLICT(group_id, pharmacy_id) DO UPDATE SET last_read_at = excluded.last_read_at
            """,
            (group_id, pharmacy_id, now),
        )
        conn.commit()
    return now


def get_unread_sister_note_counts(pharmacy_id: str) -> dict:
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT m.group_id, COUNT(n.id) AS unread_count
            FROM sister_group_members m
            LEFT JOIN sister_group_note_reads r
                ON r.group_id = m.group_id AND r.pharmacy_id = m.pharmacy_id
            LEFT JOIN sister_group_notes n
                ON n.group_id = m.group_id
               AND n.pharmacy_id != m.pharmacy_id
               AND (r.last_read_at IS NULL OR n.created_at > r.last_read_at)
            WHERE m.pharmacy_id = ?
            GROUP BY m.group_id
            """,
            (pharmacy_id,),
        ).fetchall()
    by_group = {r["group_id"]: int(r["unread_count"] or 0) for r in rows}
    return {
        "total_unread": sum(by_group.values()),
        "by_group": by_group,
    }


def list_pharmacy_payments(pharmacy_id: str) -> List[dict]:
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT id, payee, amount, due_date, note, is_paid, paid_at, created_at
            FROM pharmacy_payments
            WHERE pharmacy_id = ?
            ORDER BY due_date ASC, created_at ASC
            """,
            (pharmacy_id,),
        ).fetchall()
    return [
        {
            "id": r["id"],
            "payee": r["payee"],
            "amount": float(r["amount"]),
            "due_date": r["due_date"],
            "note": r["note"] or "",
            "is_paid": bool(r["is_paid"]),
            "paid_at": r["paid_at"],
            "created_at": r["created_at"],
        }
        for r in rows
    ]


def add_pharmacy_payment(
    pharmacy_id: str,
    payee: str,
    amount: float,
    due_date: str,
    note: str = "",
) -> dict:
    clean_payee = (payee or "").strip()
    if not clean_payee:
        raise ValueError("Depo / kurum adı boş olamaz.")
    if amount is None or float(amount) <= 0:
        raise ValueError("Tutar 0'dan büyük olmalıdır.")
    clean_date = (due_date or "").strip()
    if len(clean_date) != 10 or clean_date[4] != "-" or clean_date[7] != "-":
        raise ValueError("Geçerli bir vade tarihi girin (YYYY-AA-GG).")
    datetime.strptime(clean_date, "%Y-%m-%d")

    payment_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()
    clean_note = (note or "").strip()[:300]
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO pharmacy_payments (id, pharmacy_id, payee, amount, due_date, note, is_paid, paid_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?)
            """,
            (payment_id, pharmacy_id, clean_payee[:120], round(float(amount), 2), clean_date, clean_note, now),
        )
        conn.commit()
    return {
        "id": payment_id,
        "payee": clean_payee[:120],
        "amount": round(float(amount), 2),
        "due_date": clean_date,
        "note": clean_note,
        "is_paid": False,
        "paid_at": None,
        "created_at": now,
    }


def set_pharmacy_payment_paid(pharmacy_id: str, payment_id: str, is_paid: bool) -> Optional[dict]:
    now = datetime.utcnow().isoformat() if is_paid else None
    with get_connection() as conn:
        cur = conn.execute(
            """
            UPDATE pharmacy_payments
            SET is_paid = ?, paid_at = ?
            WHERE id = ? AND pharmacy_id = ?
            """,
            (1 if is_paid else 0, now, payment_id, pharmacy_id),
        )
        conn.commit()
        if (cur.rowcount or 0) == 0:
            return None
        row = conn.execute(
            """
            SELECT id, payee, amount, due_date, note, is_paid, paid_at, created_at
            FROM pharmacy_payments
            WHERE id = ? AND pharmacy_id = ?
            """,
            (payment_id, pharmacy_id),
        ).fetchone()
    return {
        "id": row["id"],
        "payee": row["payee"],
        "amount": float(row["amount"]),
        "due_date": row["due_date"],
        "note": row["note"] or "",
        "is_paid": bool(row["is_paid"]),
        "paid_at": row["paid_at"],
        "created_at": row["created_at"],
    }


def delete_pharmacy_payment(pharmacy_id: str, payment_id: str) -> bool:
    with get_connection() as conn:
        cur = conn.execute(
            "DELETE FROM pharmacy_payments WHERE id = ? AND pharmacy_id = ?",
            (payment_id, pharmacy_id),
        )
        conn.commit()
        return (cur.rowcount or 0) > 0


def record_site_visit(visitor_key: str) -> None:
    key = str(visitor_key or "").strip()[:128]
    if not key:
        return
    now = datetime.now(timezone.utc)
    visit_date = now.strftime("%Y-%m-%d")
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO site_visits (visitor_key, visit_date, created_at)
            VALUES (?, ?, ?)
            ON CONFLICT (visitor_key, visit_date) DO NOTHING
            """,
            (key, visit_date, now.isoformat()),
        )
        conn.commit()


def get_site_visit_stats() -> dict:
    now = datetime.now(timezone.utc)
    today_str = now.strftime("%Y-%m-%d")
    week_start_str = (now - timedelta(days=6)).strftime("%Y-%m-%d")
    with get_connection() as conn:
        today_row = conn.execute(
            "SELECT COUNT(*) AS c FROM site_visits WHERE visit_date = ?",
            (today_str,),
        ).fetchone()
        week_row = conn.execute(
            "SELECT COUNT(*) AS c FROM site_visits WHERE visit_date >= ?",
            (week_start_str,),
        ).fetchone()
        total_row = conn.execute("SELECT COUNT(*) AS c FROM site_visits").fetchone()
        unique_row = conn.execute(
            "SELECT COUNT(DISTINCT visitor_key) AS c FROM site_visits"
        ).fetchone()
    return {
        "today_visits": int(today_row["c"] if today_row else 0),
        "week_visits": int(week_row["c"] if week_row else 0),
        "total_visits": int(total_row["c"] if total_row else 0),
        "unique_visitors": int(unique_row["c"] if unique_row else 0),
    }


def _month_to_season_key(month_num: int) -> str:
    if month_num in (12, 1, 2):
        return "winter"
    if month_num in (3, 4, 5):
        return "spring"
    if month_num in (6, 7, 8):
        return "summer"
    return "autumn"


def upsert_stock_memory_meta(
    pharmacy_id: str,
    unique_products: int,
    total_units: float,
    last_filename: Optional[str] = None,
    last_source: str = "stock_report",
    last_sales_applied_at: Optional[str] = None,
    last_sales_applied_units: Optional[float] = None,
) -> dict:
    now = datetime.utcnow().isoformat()
    with get_connection() as conn:
        existing = conn.execute(
            "SELECT * FROM pharmacy_stock_memory_meta WHERE pharmacy_id = ?",
            (pharmacy_id,),
        ).fetchone()
        if existing:
            new_fn = last_filename if last_filename is not None else existing["last_filename"]
            new_src = last_source or existing["last_source"] or "stock_report"
            new_sat = last_sales_applied_at if last_sales_applied_at is not None else existing["last_sales_applied_at"]
            new_s_units = (
                float(last_sales_applied_units)
                if last_sales_applied_units is not None
                else float(existing["last_sales_applied_units"] or 0.0)
            )
            conn.execute(
                """
                UPDATE pharmacy_stock_memory_meta
                SET unique_products = ?,
                    total_units = ?,
                    last_filename = ?,
                    last_source = ?,
                    last_sales_applied_at = ?,
                    last_sales_applied_units = ?,
                    updated_at = ?
                WHERE pharmacy_id = ?
                """,
                (int(unique_products), round(float(total_units), 2), new_fn, new_src, new_sat, round(new_s_units, 2), now, pharmacy_id),
            )
        else:
            conn.execute(
                """
                INSERT INTO pharmacy_stock_memory_meta
                    (pharmacy_id, unique_products, total_units, last_filename, last_source, last_sales_applied_at, last_sales_applied_units, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    pharmacy_id,
                    int(unique_products),
                    round(float(total_units), 2),
                    last_filename,
                    last_source or "stock_report",
                    last_sales_applied_at,
                    round(float(last_sales_applied_units or 0.0), 2),
                    now,
                ),
            )
        conn.commit()
    return get_pharmacy_stock_memory_meta(pharmacy_id)


def get_pharmacy_stock_memory_meta(pharmacy_id: str) -> dict:
    with get_connection() as conn:
        meta = conn.execute(
            "SELECT * FROM pharmacy_stock_memory_meta WHERE pharmacy_id = ?",
            (pharmacy_id,),
        ).fetchone()
        snap = conn.execute(
            """
            SELECT COUNT(*) AS cnt,
                   COALESCE(SUM(CASE WHEN stock > 0 THEN stock ELSE 0 END), 0) AS pos_units,
                   MAX(updated_at) AS max_upd
            FROM pharmacy_stock_snapshot
            WHERE pharmacy_id = ?
            """,
            (pharmacy_id,),
        ).fetchone()

    cnt = int(snap["cnt"] if snap else 0)
    pos_units = round(float(snap["pos_units"] if snap and snap["pos_units"] is not None else 0.0), 2)
    max_upd = snap["max_upd"] if snap else None

    if meta:
        return {
            "is_ready": cnt > 0,
            "unique_products": cnt if cnt > 0 else int(meta["unique_products"] or 0),
            "total_units": pos_units if cnt > 0 else round(float(meta["total_units"] or 0.0), 2),
            "last_filename": meta["last_filename"],
            "last_source": meta["last_source"] or "stock_report",
            "last_sales_applied_at": meta["last_sales_applied_at"],
            "last_sales_applied_units": round(float(meta["last_sales_applied_units"] or 0.0), 2),
            "updated_at": max_upd or meta["updated_at"],
        }
    return {
        "is_ready": cnt > 0,
        "unique_products": cnt,
        "total_units": pos_units,
        "last_filename": None,
        "last_source": "sister_sync" if cnt > 0 else "none",
        "last_sales_applied_at": None,
        "last_sales_applied_units": 0.0,
        "updated_at": max_upd,
    }


def clear_pharmacy_stock_memory(pharmacy_id: str) -> int:
    with get_connection() as conn:
        cur = conn.execute("DELETE FROM pharmacy_stock_snapshot WHERE pharmacy_id = ?", (pharmacy_id,))
        conn.execute("DELETE FROM pharmacy_stock_memory_meta WHERE pharmacy_id = ?", (pharmacy_id,))
        conn.commit()
        return cur.rowcount


def apply_daily_sales_to_memories(pharmacy_id: str, sales_items: List[dict], filename: str = "") -> dict:
    """
    Günlük (veya dönemsel) satış raporu yüklendiğinde:
    1) Stok Hafızası (pharmacy_stock_snapshot) içindeki eşleşen ürünlerden satılan adedi düşer (>= 0).
    2) Yıllık Satış Hafızası (pharmacy_monthly_sales) içinde içinde bulunulan aya satış adedini ekler.
    3) Her iki hafızanın meta kayıtlarını günceller.
    """
    now = datetime.utcnow()
    now_iso = now.isoformat()
    ym = now.strftime("%Y-%m")
    season = _month_to_season_key(now.month)
    today_date = now.strftime("%Y-%m-%d")

    matched_stock_count = 0
    total_deducted_units = 0.0
    updated_sales_count = 0
    total_sales_added_units = 0.0

    with get_connection() as conn:
        snap_rows = conn.execute(
            "SELECT item_key, barcode, product_name, stock FROM pharmacy_stock_snapshot WHERE pharmacy_id = ?",
            (pharmacy_id,),
        ).fetchall()

        by_barcode = {}
        by_name = {}
        for r in snap_rows:
            row_info = {"item_key": r["item_key"], "stock": float(r["stock"] or 0.0)}
            bn = _norm_barcode_for_match(r["barcode"] or "")
            if bn:
                by_barcode[bn] = row_info
            pn = (r["product_name"] or "").strip().casefold()
            if pn:
                by_name[pn] = row_info

        for it in sales_items:
            qty = float(it.get("qty_sold") or 0.0)
            if qty <= 0:
                continue
            raw_b = str(it.get("barcode") or "-").strip() or "-"
            raw_pn = str(it.get("product_name") or "").strip()
            if not raw_pn and raw_b == "-":
                continue

            bn = _norm_barcode_for_match(raw_b)
            pn_cf = raw_pn.casefold()

            # 1) Stoktan düş
            target = by_barcode.get(bn) if bn else None
            if target is None and pn_cf:
                target = by_name.get(pn_cf)
            if target is not None:
                old_stock = target["stock"]
                new_stock = max(0.0, round(old_stock - qty, 2))
                deducted = max(0.0, round(old_stock - new_stock, 2))
                target["stock"] = new_stock
                conn.execute(
                    "UPDATE pharmacy_stock_snapshot SET stock = ?, updated_at = ? WHERE pharmacy_id = ? AND item_key = ?",
                    (new_stock, now_iso, pharmacy_id, target["item_key"]),
                )
                matched_stock_count += 1
                total_deducted_units += deducted

            # 2) Aylık satış hafızasına ekle
            ik = make_product_item_key(raw_b, raw_pn)
            existing_s = conn.execute(
                """
                SELECT qty_sold FROM pharmacy_monthly_sales
                WHERE pharmacy_id = ? AND item_key = ? AND year_month = ?
                """,
                (pharmacy_id, ik, ym),
            ).fetchone()
            if existing_s:
                new_qty = round(float(existing_s["qty_sold"] or 0.0) + qty, 2)
                conn.execute(
                    """
                    UPDATE pharmacy_monthly_sales
                    SET qty_sold = ?, updated_at = ?
                    WHERE pharmacy_id = ? AND item_key = ? AND year_month = ?
                    """,
                    (new_qty, now_iso, pharmacy_id, ik, ym),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO pharmacy_monthly_sales
                        (pharmacy_id, item_key, year_month, barcode, product_name, season, qty_sold, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (pharmacy_id, ik, ym, raw_b, raw_pn or raw_b, season, round(qty, 2), now_iso),
                )
            updated_sales_count += 1
            total_sales_added_units += qty

        # 3) Satış hafızası meta güncelle (zaten varsa)
        h_meta = conn.execute(
            "SELECT * FROM pharmacy_sales_history_meta WHERE pharmacy_id = ?",
            (pharmacy_id,),
        ).fetchone()
        if h_meta and updated_sales_count > 0:
            stats = conn.execute(
                """
                SELECT COUNT(DISTINCT year_month) AS m_cnt,
                       COUNT(DISTINCT item_key) AS u_cnt,
                       COALESCE(SUM(qty_sold), 0) AS t_units
                FROM pharmacy_monthly_sales
                WHERE pharmacy_id = ?
                """,
                (pharmacy_id,),
            ).fetchone()
            new_max_date = max(str(h_meta["max_date"] or today_date), today_date)
            conn.execute(
                """
                UPDATE pharmacy_sales_history_meta
                SET max_date = ?,
                    months_count = ?,
                    unique_products = ?,
                    total_units = ?,
                    updated_at = ?
                WHERE pharmacy_id = ?
                """,
                (
                    new_max_date,
                    int(stats["m_cnt"] or h_meta["months_count"] or 1),
                    int(stats["u_cnt"] or h_meta["unique_products"] or 0),
                    round(float(stats["t_units"] or 0.0), 2),
                    now_iso,
                    pharmacy_id,
                ),
            )

        # 4) Stok hafızası meta güncelle
        snap_stats = conn.execute(
            """
            SELECT COUNT(*) AS cnt,
                   COALESCE(SUM(CASE WHEN stock > 0 THEN stock ELSE 0 END), 0) AS pos_units
            FROM pharmacy_stock_snapshot
            WHERE pharmacy_id = ?
            """,
            (pharmacy_id,),
        ).fetchone()
        conn.commit()

    upsert_stock_memory_meta(
        pharmacy_id=pharmacy_id,
        unique_products=int(snap_stats["cnt"] if snap_stats else 0),
        total_units=float(snap_stats["pos_units"] if snap_stats else 0.0),
        last_filename=filename or None,
        last_source="daily_sales_update",
        last_sales_applied_at=now_iso,
        last_sales_applied_units=round(total_deducted_units, 2),
    )

    return {
        "matched_stock_count": matched_stock_count,
        "total_deducted_units": round(total_deducted_units, 2),
        "updated_sales_count": updated_sales_count,
        "total_sales_added_units": round(total_sales_added_units, 2),
        "year_month": ym,
    }


def lookup_barcode_full(pharmacy_id: str, query: str) -> dict:
    """
    Hızlı Barkod Arama için tek seferde 3 kaynağı da arar:
    1) Kendi Stok Hafızası (pharmacy_stock_snapshot)
    2) Yıllık Satış Hafızası (pharmacy_monthly_sales)
    3) Kardeş Eczaneler grubundaki diğer eczanelerin stokları (0 stok dahil)
    """
    raw_q = str(query or "").strip()
    if not raw_q:
        return {
            "query": "",
            "normalized_query": "",
            "in_group": False,
            "has_stock_memory": False,
            "has_sales_memory": False,
            "own_matches": [],
            "sister_matches": [],
        }

    q_bc_norm = _norm_barcode_for_match(raw_q)
    q_cf = raw_q.casefold()
    from app.services.barcode_catalog import normalize_product_name as _cat_norm
    q_pn_norm = _cat_norm(raw_q)

    with get_connection() as conn:
        own_snap_rows = conn.execute(
            """
            SELECT barcode, product_name, stock, monthly_avg_sales, updated_at
            FROM pharmacy_stock_snapshot
            WHERE pharmacy_id = ?
            """,
            (pharmacy_id,),
        ).fetchall()

        sales_rows = conn.execute(
            """
            SELECT item_key, barcode, product_name, SUM(qty_sold) AS total_sold, COUNT(DISTINCT year_month) AS months_cnt
            FROM pharmacy_monthly_sales
            WHERE pharmacy_id = ?
            GROUP BY item_key, barcode, product_name
            """,
            (pharmacy_id,),
        ).fetchall()

        h_meta = conn.execute(
            "SELECT months_count FROM pharmacy_sales_history_meta WHERE pharmacy_id = ?",
            (pharmacy_id,),
        ).fetchone()
        global_months = max(1, int(h_meta["months_count"] if h_meta and h_meta["months_count"] else 1))

        g_rows = conn.execute(
            "SELECT group_id FROM sister_group_members WHERE pharmacy_id = ?",
            (pharmacy_id,),
        ).fetchall()
        group_ids = [r["group_id"] for r in g_rows]
        in_group = len(group_ids) > 0

        sister_rows = []
        name_map = {}
        if in_group:
            members = _get_members_for_group_ids(conn, group_ids, pharmacy_id, include_self=False)
            if members:
                sib_ids = [m["pharmacy_id"] for m in members]
                name_map = {m["pharmacy_id"]: m["pharmacy_name"] for m in members}
                ph = ",".join("?" for _ in sib_ids)
                sister_rows = conn.execute(
                    f"""
                    SELECT pharmacy_id, barcode, product_name, stock, monthly_avg_sales, updated_at
                    FROM pharmacy_stock_snapshot
                    WHERE pharmacy_id IN ({ph})
                    """,
                    sib_ids,
                ).fetchall()

    # Satış hafızası indeksleri
    sales_by_bc = {}
    sales_by_name = {}
    for sr in sales_rows:
        s_entry = {
            "barcode": str(sr["barcode"] or "-").strip() or "-",
            "product_name": str(sr["product_name"] or "").strip(),
            "total_sold": round(float(sr["total_sold"] or 0.0), 1),
            "monthly_avg": round(float(sr["total_sold"] or 0.0) / max(1, int(global_months)), 2),
        }
        bn = _norm_barcode_for_match(s_entry["barcode"])
        if bn:
            sales_by_bc[bn] = s_entry
        pnc = s_entry["product_name"].casefold()
        if pnc:
            sales_by_name[pnc] = s_entry

    def _is_match(barcode_val: str, name_val: str) -> int:
        # 3 = exact normalized barcode, 2 = partial barcode, 1 = product name match, 0 = no match
        bn = _norm_barcode_for_match(barcode_val)
        if q_bc_norm and bn:
            if bn == q_bc_norm:
                return 3
            if len(q_bc_norm) >= 4 and (q_bc_norm in bn or bn in q_bc_norm):
                return 2
        if name_val:
            ncf = name_val.casefold()
            if q_cf in ncf:
                return 1
            if q_pn_norm and q_pn_norm in _cat_norm(name_val):
                return 1
        return 0

    own_matches = []
    seen_own = set()
    for r in own_snap_rows:
        b = str(r["barcode"] or "-").strip() or "-"
        pn = str(r["product_name"] or "").strip()
        score = _is_match(b, pn)
        if score == 0:
            continue
        bn = _norm_barcode_for_match(b)
        s_info = sales_by_bc.get(bn) if bn else None
        if not s_info and pn:
            s_info = sales_by_name.get(pn.casefold())
        dedup_k = bn or pn.casefold()
        seen_own.add(dedup_k)
        snap_monthly = round(float(r["monthly_avg_sales"]), 2) if r["monthly_avg_sales"] is not None else None
        own_matches.append({
            "barcode": b,
            "product_name": pn,
            "stock": round(float(r["stock"] or 0.0), 2),
            "monthly_avg": s_info["monthly_avg"] if s_info else snap_monthly,
            "total_sold": s_info["total_sold"] if s_info else None,
            "source": "Stok Hafızası",
            "updated_at": r["updated_at"],
            "_score": score,
        })

    # Stok hafızasında olmayan ama Satış hafızasında bulunan ürünler
    for sr in sales_rows:
        b = str(sr["barcode"] or "-").strip() or "-"
        pn = str(sr["product_name"] or "").strip()
        score = _is_match(b, pn)
        if score == 0:
            continue
        bn = _norm_barcode_for_match(b)
        dedup_k = bn or pn.casefold()
        if dedup_k in seen_own:
            continue
        seen_own.add(dedup_k)
        own_matches.append({
            "barcode": b,
            "product_name": pn,
            "stock": None,
            "monthly_avg": round(float(sr["total_sold"] or 0.0) / max(1, int(global_months)), 2),
            "total_sold": round(float(sr["total_sold"] or 0.0), 1),
            "source": "Satış Hafızası",
            "updated_at": None,
            "_score": score,
        })

    own_matches.sort(key=lambda x: (-x["_score"], -(x["stock"] if x["stock"] is not None else -1), x["product_name"].casefold()))
    for m in own_matches:
        m.pop("_score", None)

    sister_matches = []
    for r in sister_rows:
        b = str(r["barcode"] or "-").strip() or "-"
        pn = str(r["product_name"] or "").strip()
        score = _is_match(b, pn)
        if score == 0:
            continue
        sister_matches.append({
            "pharmacy_id": r["pharmacy_id"],
            "pharmacy_name": name_map.get(r["pharmacy_id"], "Kardeş Eczane"),
            "barcode": b,
            "product_name": pn,
            "stock": round(float(r["stock"] or 0.0), 2),
            "monthly_avg_sales": round(float(r["monthly_avg_sales"]), 2) if r["monthly_avg_sales"] is not None else None,
            "updated_at": r["updated_at"],
            "_score": score,
        })

    sister_matches.sort(key=lambda x: (-x["_score"], -x["stock"], x["pharmacy_name"].casefold()))
    for m in sister_matches:
        m.pop("_score", None)

    return {
        "query": raw_q,
        "normalized_query": q_bc_norm or q_cf,
        "in_group": in_group,
        "has_stock_memory": len(own_snap_rows) > 0,
        "has_sales_memory": len(sales_rows) > 0,
        "own_matches": own_matches[:12],
        "sister_matches": sister_matches[:20],
    }
