import io
import json
import unittest
from fastapi.testclient import TestClient
from openpyxl import Workbook, load_workbook

from app.main import app


import os
import tempfile
from app.core.config import settings
from app.db.database import init_db

class TestStockAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
        cls._tmp_db.close()
        settings.SQLITE_PATH = cls._tmp_db.name
        init_db()
        cls.client = TestClient(app)
        reg = cls.client.post(
            "/api/auth/register",
            json={
                "pharmacy_name": "Test Eczanesi",
                "full_name": "Ecz. Test",
                "email": "test@eczane.com",
                "password": "testpassword123",
            },
        )
        cls.auth_headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    @classmethod
    def tearDownClass(cls):
        if os.path.exists(cls._tmp_db.name):
            os.remove(cls._tmp_db.name)

    def setUp(self):
        self.headers = self.__class__.auth_headers

    def _build_xlsx(self, rows):
        wb = Workbook()
        ws = wb.active
        for r in rows:
            ws.append(r)
        buf = io.BytesIO()
        wb.save(buf)
        return buf.getvalue()

    def test_health(self):
        res = self.client.get("/api/health")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["status"], "ok")

    def test_analyze_bilge_eczanem_format_with_negatives_and_duplicates(self):
        rows = [
            ["BİLGE ECZANEM GÜNLÜK STOK RAPORU", "", "", ""],
            ["Tarih: 15.12.2026", "", "", ""],
            ["Barkod No", "İlaç Adı", "Birim Fiyat", "Mevcut Stok"],
            [8699546010011, "ŞURUP ÖRNEK 100 ML", 120.5, 0],
            [8699546010022, "ARVELES 25 MG 20 TB", 85.0, 12],
            [8699546010033, "ÇOCUK ŞURUBU", 95.0, 0],
            [8699546010011, "ŞURUP ÖRNEK 100 ML", 120.5, 0],  # Mükerrer barkod
            [8699546010044, "EKSİ STOKLU İLAÇ", 45.0, -3],     # Negatif stok
            [8699546010055, "PAROL 500 MG 20 TB", 55.0, "0,00"],
        ]
        xlsx_bytes = self._build_xlsx(rows)

        res = self.client.post(
            "/api/stock/analyze",
            headers=self.headers,
            files={"file": ("gunluk_stok.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()

        summary = data["summary"]
        self.assertEqual(summary["total_products"], 5)
        self.assertEqual(summary["in_stock_count"], 1)
        self.assertEqual(summary["zero_stock_count"], 3)
        self.assertEqual(summary["negative_stock_count"], 1)
        self.assertEqual(summary["duplicate_count"], 1)

        names = [item["product_name"] for item in data["order_list"]]
        self.assertEqual(
            names,
            ["ÇOCUK ŞURUBU", "PAROL 500 MG 20 TB", "ŞURUP ÖRNEK 100 ML"],
        )

        self.assertEqual(len(data["negative_stock_items"]), 1)
        self.assertEqual(data["negative_stock_items"][0]["product_name"], "EKSİ STOKLU İLAÇ")
        self.assertEqual(data["negative_stock_items"][0]["stock"], -3.0)

    def test_flexible_column_names(self):
        rows = [
            ["Karekod", "Ürün", "Kalan"],
            ["8690001", "ASPİRİN", 0],
            ["8690002", "MAJEZİK", 5],
        ]
        xlsx_bytes = self._build_xlsx(rows)
        res = self.client.post(
            "/api/stock/analyze",
            headers=self.headers,
            files={"file": ("stok.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["summary"]["zero_stock_count"], 1)

    def test_invalid_extension_rejected(self):
        res = self.client.post(
            "/api/stock/analyze",
            headers=self.headers,
            files={"file": ("not_excel.csv", b"a,b,c", "text/csv")},
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("Desteklenmeyen dosya formatı", res.json()["detail"])

    def test_missing_stock_column_rejected(self):
        rows = [
            ["Barkod", "Ürün Adı", "Fiyat"],
            ["8690001", "ASPİRİN", 50],
        ]
        xlsx_bytes = self._build_xlsx(rows)
        res = self.client.post(
            "/api/stock/analyze",
            headers=self.headers,
            files={"file": ("hatali.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("tespit edilemedi", res.json()["detail"])

    def test_merge_weekly_sales_report(self):
        # 1 haftalık satış raporu: aynı ürün farklı günlerde birden fazla satırda
        sales_rows = [
            ["BİLGE ECZANEM 7 GÜNLÜK SATIŞ RAPORU", "", ""],
            ["Barkod", "Ürün Adı", "Satış Miktarı"],
            ["8699546010033", "ÇOCUK ŞURUBU", 4],
            ["8699546010033", "ÇOCUK ŞURUBU", 3],  # Toplam 7 adet (günde 1)
            ["8699546010055", "PAROL 500 MG 20 TB", 14],  # Günde 2 adet
        ]
        sales_bytes = self._build_xlsx(sales_rows)

        order_list = [
            {"barcode": "8699546010033", "product_name": "ÇOCUK ŞURUBU", "stock": 0},
            {"barcode": "8699546010055", "product_name": "PAROL 500 MG 20 TB", "stock": 0},
            {"barcode": "8699546010099", "product_name": "SATIŞI OLMAYAN İLAÇ", "stock": 0},
        ]

        res = self.client.post(
            "/api/stock/merge-sales",
            headers=self.headers,
            files={"file": ("haftalik_satis.xlsx", sales_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
            data={
                "order_list_json": json.dumps(order_list),
                "period_days": "7",
                "target_days": "7",
            },
        )
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()

        self.assertEqual(data["sales_summary"]["total_units_sold"], 21.0)
        self.assertEqual(data["sales_summary"]["matched_zero_stock_count"], 2)
        self.assertEqual(data["sales_summary"]["total_recommended_units"], 21)

        items_by_name = {i["product_name"]: i for i in data["order_list"]}
        self.assertEqual(items_by_name["ÇOCUK ŞURUBU"]["period_sold"], 7.0)
        self.assertEqual(items_by_name["ÇOCUK ŞURUBU"]["recommended_order"], 7)
        self.assertEqual(items_by_name["PAROL 500 MG 20 TB"]["recommended_order"], 14)
        self.assertEqual(items_by_name["SATIŞI OLMAYAN İLAÇ"]["recommended_order"], 0)

    def test_export_order_excel_standard_and_with_sales(self):
        payload_standard = {
            "items": [
                {"barcode": "8699546010033", "product_name": "ÇOCUK ŞURUBU", "stock": 0},
            ]
        }
        res = self.client.post("/api/stock/export", headers=self.headers, json=payload_standard)
        self.assertEqual(res.status_code, 200)
        wb = load_workbook(io.BytesIO(res.content))
        ws = wb.active
        self.assertEqual([ws.cell(row=1, column=c).value for c in range(1, 4)], ["Barkod", "Ürün Adı", "Mevcut Stok"])

        payload_sales = {
            "items": [
                {
                    "barcode": "8699546010033",
                    "product_name": "ÇOCUK ŞURUBU",
                    "stock": 0,
                    "period_sold": 7,
                    "daily_avg_sales": 1.0,
                    "recommended_order": 7,
                },
            ]
        }
        res2 = self.client.post("/api/stock/export", headers=self.headers, json=payload_sales)
        self.assertEqual(res2.status_code, 200)
        wb2 = load_workbook(io.BytesIO(res2.content))
        ws2 = wb2.active
        self.assertEqual(
            [ws2.cell(row=1, column=c).value for c in range(1, 6)],
            ["Barkod", "Ürün Adı", "Mevcut Stok", "Dönem Satışı", "Önerilen Sipariş"],
        )
        self.assertEqual(ws2.cell(row=2, column=5).value, 7)



    def test_standalone_sales_analysis_and_export(self):
        sales_rows = [
            ["Barkod", "Ürün Adı", "Satış Miktarı"],
            ["869001", "PAROL 500 MG", 10],
            ["869001", "PAROL 500 MG", 4],
            ["869002", "ARVELES 25 MG", 21],
        ]
        sales_bytes = self._build_xlsx(sales_rows)
        res = self.client.post(
            "/api/stock/analyze-sales",
            headers=self.headers,
            files={"file": ("aylik_satis.xlsx", sales_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
            data={"period_days": "30", "target_days": "14"},
        )
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()
        self.assertEqual(data["summary"]["unique_products_count"], 2)
        self.assertEqual(data["summary"]["total_units_sold"], 35.0)
        # En çok satandan aza sıralı: ARVELES (21) > PAROL (14)
        self.assertEqual(data["items"][0]["product_name"], "ARVELES 25 MG")
        self.assertEqual(data["items"][1]["total_sold"], 14.0)

        exp = self.client.post("/api/stock/export-sales", headers=self.headers, json={"items": data["items"]})
        self.assertEqual(exp.status_code, 200)
        wb = load_workbook(io.BytesIO(exp.content))
        ws = wb.active
        self.assertEqual(
            [ws.cell(row=1, column=c).value for c in range(1, 6)],
            ["Barkod", "Ürün Adı", "Toplam Satış", "Günlük Ort.", "Önerilen Stok"],
        )



    def test_price_hike_simulator_and_export(self):
        rows = [
            ["Barkod", "Ürün Adı", "Satış Miktarı", "Alış Fiyatı"],
            ["8691001", "HIZLI İLAÇ A", 90, 100.0],
            ["8691002", "YAVAŞ İLAÇ B", 5, 200.0],
        ]
        xlsx_bytes = self._build_xlsx(rows)
        res = self.client.post(
            "/api/stock/simulate-hike",
            headers=self.headers,
            files={"file": ("satis_90g.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
            data={
                "period_days": "90",
                "budget_tl": "5000",
                "expected_hike_pct": "20",
                "max_stock_days": "45",
                "default_unit_cost": "100",
            },
        )
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()
        self.assertTrue(data["summary"]["cost_column_detected"])
        self.assertEqual(data["items"][0]["product_name"], "HIZLI İLAÇ A")
        self.assertEqual(data["items"][0]["recommended_qty"], 45)
        self.assertEqual(data["items"][0]["allocated_budget"], 4500.0)
        self.assertEqual(data["items"][0]["estimated_gain"], 900.0)

        exp = self.client.post("/api/stock/export-hike", headers=self.headers, json={"items": data["items"]})
        self.assertEqual(exp.status_code, 200)
        wb = load_workbook(io.BytesIO(exp.content))
        ws = wb.active
        self.assertEqual(ws.cell(row=1, column=8).value, "Tahmini Zam Kazancı (TL)")



    def test_duty_prep_two_days_and_stock_comparison(self):
        day1_bytes = self._build_xlsx([
            ["Barkod", "Ürün Adı", "Satış Miktarı"],
            ["8692001", "PEDİATRİK ŞURUP", 4],
            ["8692002", "GÖZ DAMLASI", 2],
        ])
        day2_bytes = self._build_xlsx([
            ["Barkod", "Ürün Adı", "Satış Miktarı"],
            ["8692001", "PEDİATRİK ŞURUP", 6],  # 00:00 sonrası +6 => Toplam 10
        ])
        stock_bytes = self._build_xlsx([
            ["Barkod", "Ürün Adı", "Mevcut Stok"],
            ["8692001", "PEDİATRİK ŞURUP", 0],  # Stok 0 -> tamamlanacak!
            ["8692002", "GÖZ DAMLASI", 10],
        ])

        res = self.client.post(
            "/api/stock/analyze-duty",
            headers=self.headers,
            files={
                "day1_file": ("nobet_gun1.xlsx", day1_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
                "day2_file": ("nobet_gun2.xlsx", day2_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
                "stock_file": ("guncel_stok.xlsx", stock_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
            },
            data={"safety_multiplier": "1.2"},
        )
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()
        self.assertEqual(data["summary"]["files_processed"], 2)
        self.assertEqual(data["summary"]["total_duty_units_sold"], 12.0)
        self.assertEqual(data["summary"]["critical_missing_count"], 1)

        first = data["items"][0]
        self.assertEqual(first["product_name"], "PEDİATRİK ŞURUP")
        self.assertEqual(first["duty_sold"], 10.0)
        self.assertEqual(first["recommended_duty_stock"], 12)
        self.assertEqual(first["missing_qty"], 12)

        exp = self.client.post("/api/stock/export-duty", headers=self.headers, json={"items": data["items"]})
        self.assertEqual(exp.status_code, 200)
        wb = load_workbook(io.BytesIO(exp.content))
        ws = wb.active
        self.assertEqual(ws.cell(row=1, column=6).value, "Tamamlanacak Adet")



    def test_runout_countdown_and_export(self):
        stock_bytes = self._build_xlsx([
            ["Barkod", "Ürün Adı", "Mevcut Stok"],
            ["8693001", "ACİL BİTECEK İLAÇ", 4],   # Günde 2 satıyor -> 2 gün kaldı
            ["8693002", "BOL STOKLU İLAÇ", 60],    # Günde 1 satıyor -> 60 gün kaldı (listeye girmez)
        ])
        sales_bytes = self._build_xlsx([
            ["Barkod", "Ürün Adı", "Satış Miktarı"],
            ["8693001", "ACİL BİTECEK İLAÇ", 60],  # 30 günde 60 = günde 2
            ["8693002", "BOL STOKLU İLAÇ", 30],    # 30 günde 30 = günde 1
        ])

        res = self.client.post(
            "/api/stock/analyze-runout",
            headers=self.headers,
            files={
                "stock_file": ("stok.xlsx", stock_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
                "sales_file": ("satis_30g.xlsx", sales_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
            },
            data={"period_days": "30", "alert_threshold_days": "5", "target_days": "14"},
        )
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()
        self.assertEqual(data["summary"]["at_risk_count"], 1)
        self.assertEqual(data["items"][0]["product_name"], "ACİL BİTECEK İLAÇ")
        self.assertEqual(data["items"][0]["days_remaining"], 2.0)
        self.assertEqual(data["items"][0]["recommended_order"], 24)  # (2 * 14) - 4 = 24

        exp = self.client.post("/api/stock/export-runout", headers=self.headers, json={"items": data["items"]})
        self.assertEqual(exp.status_code, 200)
        wb = load_workbook(io.BytesIO(exp.content))
        ws = wb.active
        self.assertEqual(ws.cell(row=1, column=5).value, "Kalan Gün")



    def test_auth_login_me_and_unauthorized_stock(self):
        # Yetkisiz istek reddedilmeli
        unauth = self.client.post(
            "/api/stock/analyze",
            files={"file": ("x.xlsx", b"123", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        self.assertEqual(unauth.status_code, 401)

        # Aynı e-posta ile ikinci kayıt reddedilmeli
        dup = self.client.post(
            "/api/auth/register",
            json={
                "pharmacy_name": "Başka Eczane",
                "full_name": "Ecz. İki",
                "email": "test@eczane.com",
                "password": "password123",
            },
        )
        self.assertEqual(dup.status_code, 400)

        # Giriş ve /me kontrolü
        login = self.client.post(
            "/api/auth/login",
            json={"email": "test@eczane.com", "password": "testpassword123"},
        )
        self.assertEqual(login.status_code, 200)
        token = login.json()["access_token"]
        me = self.client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["pharmacy_name"], "Test Eczanesi")



    def test_admin_panel_list_toggle_and_role_guard(self):
        # İlk kayıt olan test@eczane.com otomatik admin rolünde
        res = self.client.get("/api/admin/pharmacies", headers=self.headers)
        self.assertEqual(res.status_code, 200, res.text)
        self.assertGreaterEqual(res.json()["total_count"], 1)

        # İkinci eczane kaydı (pharmacist rolü)
        reg2 = self.client.post(
            "/api/auth/register",
            json={
                "pharmacy_name": "İkinci Eczane",
                "full_name": "Ecz. Veli",
                "email": "veli@eczane.com",
                "password": "password123",
            },
        )
        self.assertEqual(reg2.status_code, 201)
        p2_id = reg2.json()["user"]["pharmacy_id"]
        p2_headers = {"Authorization": f"Bearer {reg2.json()['access_token']}"}

        # Normal eczane yönetici paneline erişememeli (403)
        forbidden = self.client.get("/api/admin/pharmacies", headers=p2_headers)
        self.assertEqual(forbidden.status_code, 403)

        # Yönetici ikinci eczaneyi pasif yapıp planını 'pro' yapabilmeli
        patch = self.client.patch(
            f"/api/admin/pharmacies/{p2_id}",
            headers=self.headers,
            json={"is_active": False, "plan": "pro"},
        )
        self.assertEqual(patch.status_code, 200)
        self.assertFalse(patch.json()["is_active"])
        self.assertEqual(patch.json()["plan"], "pro")

        # Pasif yapılan eczanenin mevcut tokenı artık reddedilmeli (401)
        blocked = self.client.get("/api/auth/me", headers=p2_headers)
        self.assertEqual(blocked.status_code, 401)



    def test_trial_14_days_expiration_and_admin_extension(self):
        from datetime import datetime, timedelta
        from app.db.database import get_connection

        # Yeni kayıt olan ikinci eczane 14 günlük deneme ile başlamalı
        reg = self.client.post(
            "/api/auth/register",
            json={
                "pharmacy_name": "Deneme Eczanesi",
                "full_name": "Ecz. Ayşe",
                "email": "ayse@eczane.com",
                "password": "password123",
            },
        )
        self.assertEqual(reg.status_code, 201, reg.text)
        user_data = reg.json()["user"]
        self.assertEqual(user_data["plan"], "trial")
        self.assertEqual(user_data["trial_days_left"], 14)
        p_id = user_data["pharmacy_id"]
        p_headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

        # Deneme süresini geçmişe çek
        past_ts = (datetime.utcnow() - timedelta(days=1)).isoformat()
        with get_connection() as conn:
            conn.execute("UPDATE pharmacies SET trial_ends_at = ? WHERE id = ?", (past_ts, p_id))
            conn.commit()

        # Giriş ve API erişimi 403 ile engellenmeli
        login_blocked = self.client.post(
            "/api/auth/login",
            json={"email": "ayse@eczane.com", "password": "password123"},
        )
        self.assertEqual(login_blocked.status_code, 403)
        self.assertIn("14 günlük", login_blocked.json()["detail"])

        api_blocked = self.client.get("/api/auth/me", headers=p_headers)
        self.assertEqual(api_blocked.status_code, 403)

        # Yönetici +14 gün uzatınca erişim tekrar açılmalı
        ext = self.client.patch(
            f"/api/admin/pharmacies/{p_id}",
            headers=self.headers,
            json={"extend_trial_days": 14},
        )
        self.assertEqual(ext.status_code, 200, ext.text)
        self.assertGreaterEqual(ext.json()["trial_days_left"], 13)

        me_ok = self.client.get("/api/auth/me", headers=p_headers)
        self.assertEqual(me_ok.status_code, 200)



    def test_price_hike_bilge_total_maliyet_column(self):
        # Bilge Eczanem SATIŞ.xls formatı: Maliyet sütunu satırdaki Sat.Adet'in toplam maliyetidir
        rows = [
            ["Ürün Adı", "Sat.Adet", "Fiyatı", "Stok Mik.", "Maliyet"],
            ["ARVELES 25 MG", 5, 118.47, 10, 350.0],  # Kutu başı maliyet = 350 / 5 = 70 TL
        ]
        xlsx_bytes = self._build_xlsx(rows)
        res = self.client.post(
            "/api/stock/simulate-hike",
            headers=self.headers,
            files={"file": ("satis.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
            data={
                "period_days": "30",
                "budget_tl": "1000",
                "expected_hike_pct": "20",
                "max_stock_days": "30",
                "default_unit_cost": "120",
            },
        )
        self.assertEqual(res.status_code, 200, res.text)
        item = res.json()["items"][0]
        self.assertEqual(item["unit_cost"], 70.0)
        self.assertEqual(item["recommended_qty"], 5)
        self.assertEqual(item["allocated_budget"], 350.0)



    def test_daily_order_low_stock_items(self):
        rows = [
            ["Barkod", "Ürün Adı", "Mevcut Stok"],
            ["8690001", "SIFIR İLAÇ", 0],
            ["8690002", "AZ KALAN İLAÇ B", 3],
            ["8690003", "ÇOK AZ İLAÇ A", 1],
            ["8690004", "BOL İLAÇ", 20],
            ["8690005", "EKSİ İLAÇ", -2],
        ]
        xlsx_bytes = self._build_xlsx(rows)
        res = self.client.post(
            "/api/stock/analyze",
            headers=self.headers,
            files={"file": ("stok.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
            data={"low_stock_threshold": "3"},
        )
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()
        self.assertEqual(data["summary"]["zero_stock_count"], 1)
        self.assertEqual(data["summary"]["low_stock_count"], 2)
        self.assertEqual(data["summary"]["low_stock_threshold"], 3)
        self.assertEqual(data["summary"]["negative_stock_count"], 1)
        # En az kalan (1) önce gelmeli
        self.assertEqual([i["product_name"] for i in data["low_stock_items"]], ["ÇOK AZ İLAÇ A", "AZ KALAN İLAÇ B"])



    def test_sister_pharmacy_group_sync_match_search_and_isolation(self):
        # A (self.headers = Test Eczanesi) grup oluşturur
        grp_res = self.client.post("/api/sister/group", headers=self.headers, json={"name": "Merkez Ortak Alım"})
        self.assertEqual(grp_res.status_code, 200, grp_res.text)
        self.assertTrue(grp_res.json()["in_group"])
        invite_code = grp_res.json()["group"]["invite_code"]
        self.assertTrue(invite_code.startswith("KRD-"))

        # B (Güneş Eczanesi) kayıt olur ve davet koduyla katılır
        reg_b = self.client.post(
            "/api/auth/register",
            json={
                "pharmacy_name": "Güneş Eczanesi",
                "full_name": "Ecz. Güneş",
                "email": "gunes@eczane.com",
                "password": "password123",
            },
        )
        self.assertEqual(reg_b.status_code, 201, reg_b.text)
        headers_b = {"Authorization": f"Bearer {reg_b.json()['access_token']}"}

        # Yanlış davet kodu reddedilmeli
        bad_join = self.client.post("/api/sister/group/join", headers=headers_b, json={"invite_code": "KRD-0000"})
        self.assertEqual(bad_join.status_code, 400)

        join_b = self.client.post("/api/sister/group/join", headers=headers_b, json={"invite_code": invite_code})
        self.assertEqual(join_b.status_code, 200, join_b.text)
        self.assertEqual(len(join_b.json()["group"]["members"]), 2)

        # B stok Excel'ini grupla paylaşır
        b_bytes = self._build_xlsx([
            ["Barkod", "Ürün Adı", "Mevcut Stok"],
            ["8699001", "PAROL 500 MG", 14],
            ["8699002", "ARVELES 25 MG", 0],
        ])
        sync_b = self.client.post(
            "/api/sister/stock/sync",
            headers=headers_b,
            files={"file": ("stok_b.xlsx", b_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        self.assertEqual(sync_b.status_code, 200, sync_b.text)
        self.assertEqual(sync_b.json()["shared_count"], 2)

        # A kendi sıfır stoklu ürünü için eşleştirme yapar -> Güneş Eczanesi: 14 adet gelmeli
        match_a = self.client.post(
            "/api/sister/stock/match",
            headers=self.headers,
            json={"items": [{"barcode": "8699001", "product_name": "PAROL 500 MG"}]},
        )
        self.assertEqual(match_a.status_code, 200, match_a.text)
        self.assertTrue(match_a.json()["in_group"])
        found = match_a.json()["matches"].get("8699001||parol 500 mg", [])
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0]["pharmacy_name"], "Güneş Eczanesi")
        self.assertEqual(found[0]["stock"], 14.0)

        # Ortak arama ve Excel dışa aktarma
        search = self.client.get("/api/sister/stock/search?q=parol", headers=self.headers)
        self.assertEqual(search.status_code, 200, search.text)
        self.assertEqual(search.json()["total_unique_products"], 1)
        self.assertEqual(search.json()["total_group_units"], 14.0)

        exp = self.client.post("/api/sister/stock/export", headers=self.headers, json={"items": search.json()["items"]})
        self.assertEqual(exp.status_code, 200)
        wb = load_workbook(io.BytesIO(exp.content))
        self.assertEqual(wb.active.cell(row=1, column=3).value, "Toplam Grup Stoğu")

        # Grup dışındaki C eczanesi hiçbir stoğu görememeli
        reg_c = self.client.post(
            "/api/auth/register",
            json={
                "pharmacy_name": "Yabancı Eczane",
                "full_name": "Ecz. C",
                "email": "yabanci@eczane.com",
                "password": "password123",
            },
        )
        headers_c = {"Authorization": f"Bearer {reg_c.json()['access_token']}"}
        search_c = self.client.get("/api/sister/stock/search?q=parol", headers=headers_c)
        self.assertEqual(search_c.status_code, 200)
        self.assertFalse(search_c.json()["in_group"])
        self.assertEqual(len(search_c.json()["items"]), 0)

        # B paylaşımını siler ve gruptan çıkar
        del_b = self.client.delete("/api/sister/stock", headers=headers_b)
        self.assertEqual(del_b.status_code, 200)
        leave_b = self.client.delete("/api/sister/group/leave", headers=headers_b)
        self.assertEqual(leave_b.status_code, 200)



    def test_sister_multi_group_and_monthly_avg_sales(self):
        # A iki farklı grup kurabilmeli
        g1 = self.client.post("/api/sister/group", headers=self.headers, json={"name": "Aile Grubu"})
        self.assertEqual(g1.status_code, 200, g1.text)
        g1_id = g1.json()["group"]["group_id"]

        g2 = self.client.post("/api/sister/group", headers=self.headers, json={"name": "İlçe Ortak Alım"})
        self.assertEqual(g2.status_code, 200, g2.text)
        g2_id = g2.json()["group"]["group_id"]
        g2_code = g2.json()["group"]["invite_code"]
        self.assertEqual(len(g2.json()["groups"]), 2)

        # B (Güneş) ikinci gruba katılır ve SATIŞ.xls formatında stok + satış paylaşır
        reg_b = self.client.post(
            "/api/auth/register",
            json={
                "pharmacy_name": "Güneş Eczanesi",
                "full_name": "Ecz. Güneş",
                "email": "gunes2@eczane.com",
                "password": "password123",
            },
        )
        headers_b = {"Authorization": f"Bearer {reg_b.json()['access_token']}"}
        self.client.post("/api/sister/group/join", headers=headers_b, json={"invite_code": g2_code})

        # 30 günlük raporda 15 kutu satış => aylık ort. 15/ay; stok 30 => 60 gün yeterlilik
        b_bytes = self._build_xlsx([
            ["Ürün Adı", "Sat.Adet", "Stok Mik."],
            ["PAROL 500 MG", 15, 30],
        ])
        sync = self.client.post(
            "/api/sister/stock/sync",
            headers=headers_b,
            files={"file": ("satis.xlsx", b_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
            data={"period_days": "30"},
        )
        self.assertEqual(sync.status_code, 200, sync.text)
        self.assertEqual(sync.json()["sales_count"], 1)

        # Grup 2'de aylık çıkış ve 60 gün yeterlilik görünmeli
        s2 = self.client.get(f"/api/sister/stock/search?group_id={g2_id}&q=parol", headers=self.headers)
        self.assertEqual(s2.status_code, 200, s2.text)
        item = s2.json()["items"][0]
        self.assertEqual(item["total_stock"], 30.0)
        self.assertEqual(item["group_monthly_sales"], 15.0)
        self.assertEqual(item["group_days_of_cover"], 60.0)

        # Grup 1'de (Güneş yok) bu ürün görünmemeli
        s1 = self.client.get(f"/api/sister/stock/search?group_id={g1_id}&q=parol", headers=self.headers)
        self.assertEqual(s1.status_code, 200)
        self.assertEqual(len(s1.json()["items"]), 0)

        # A sadece Grup 1'den çıkar, Grup 2'de kalır
        leave1 = self.client.delete(f"/api/sister/group/leave?group_id={g1_id}", headers=self.headers)
        self.assertEqual(leave1.status_code, 200)
        status_after = self.client.get("/api/sister/group", headers=self.headers)
        self.assertEqual(len(status_after.json()["groups"]), 1)
        self.assertEqual(status_after.json()["groups"][0]["group_id"], g2_id)
        self.client.delete(f"/api/sister/group/leave?group_id={g2_id}", headers=self.headers)
        self.client.delete(f"/api/sister/group/leave?group_id={g2_id}", headers=headers_b)



    def test_fixed_env_admin_account_and_no_first_user_admin(self):
        from app.core.config import settings
        from app.core.security import hash_password
        from app.db.database import ensure_configured_admin

        old_email, old_pw = settings.ADMIN_EMAIL, settings.ADMIN_PASSWORD
        try:
            settings.ADMIN_EMAIL = "yonetici@eczaneasistan.com"
            settings.ADMIN_PASSWORD = "SuperSecretAdminPassword123!"
            ensure_configured_admin(hash_password)

            # Sabit yönetici giriş yapabilmeli ve admin paneline erişebilmeli
            login_adm = self.client.post(
                "/api/auth/login",
                json={"email": "yonetici@eczaneasistan.com", "password": "SuperSecretAdminPassword123!"},
            )
            self.assertEqual(login_adm.status_code, 200, login_adm.text)
            self.assertEqual(login_adm.json()["user"]["role"], "admin")
            adm_headers = {"Authorization": f"Bearer {login_adm.json()['access_token']}"}
            adm_panel = self.client.get("/api/admin/pharmacies", headers=adm_headers)
            self.assertEqual(adm_panel.status_code, 200)

            # Yeni kayıt olan kullanıcı kesinlikle normal eczane + 14 gün deneme olmalı
            reg = self.client.post(
                "/api/auth/register",
                json={
                    "pharmacy_name": "Normal Eczane",
                    "full_name": "Ecz. Normal",
                    "email": "normal@eczane.com",
                    "password": "password123",
                },
            )
            self.assertEqual(reg.status_code, 201, reg.text)
            self.assertEqual(reg.json()["user"]["role"], "pharmacist")
            self.assertEqual(reg.json()["user"]["plan"], "trial")
        finally:
            settings.ADMIN_EMAIL, settings.ADMIN_PASSWORD = old_email, old_pw



    def test_sister_joint_order_export_excel(self):
        reg = self.client.post(
            "/api/auth/register",
            json={
                "email": "joint_export@eczane.com",
                "password": "Password123!",
                "full_name": "Ecz. Test",
                "pharmacy_name": "Ortak Alim Eczanesi",
            },
        )
        if reg.status_code == 200:
            tok = reg.json()["access_token"]
        else:
            login = self.client.post(
                "/api/auth/login",
                json={"email": "joint_export@eczane.com", "password": "Password123!"},
            )
            self.assertEqual(login.status_code, 200)
            tok = login.json()["access_token"]
        payload = {
            "target_days": 60,
            "items": [
                {
                    "barcode": "8699514090012",
                    "product_name": "PAROL 500 MG TABLET",
                    "total_stock": 15,
                    "group_monthly_sales": 60,
                    "total_need": 105,
                    "mf_rule": "10+2",
                    "total_mf": 20,
                    "members": [
                        {
                            "pharmacy_name": "Ortak Alim Eczanesi",
                            "stock": 5,
                            "monthly_avg_sales": 30,
                            "need": 55,
                            "mf_share": 10,
                            "is_self": True,
                        },
                        {
                            "pharmacy_name": "Gunes Eczanesi",
                            "stock": 10,
                            "monthly_avg_sales": 30,
                            "need": 50,
                            "mf_share": 10,
                            "is_self": False,
                        },
                    ],
                }
            ],
        }
        res = self.client.post(
            "/api/sister/stock/export-joint-order",
            json=payload,
            headers={"Authorization": f"Bearer {tok}"},
        )
        self.assertEqual(res.status_code, 200)
        self.assertIn(
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            res.headers.get("content-type", ""),
        )
        self.assertIn("kardes_eczane_ortak_alim_60gun", res.headers.get("content-disposition", ""))
        self.assertTrue(len(res.content) > 1000)


    def test_ignored_products_and_smart_threshold_suggestions(self):
        import io
        import pandas as pd

        reg = self.client.post(
            "/api/auth/register",
            json={
                "email": "smart_daily@eczane.com",
                "password": "Password123!",
                "full_name": "Ecz. Akilli",
                "pharmacy_name": "Akilli Eczanesi",
            },
        )
        if reg.status_code == 200:
            tok = reg.json()["access_token"]
        else:
            login = self.client.post(
                "/api/auth/login",
                json={"email": "smart_daily@eczane.com", "password": "Password123!"},
            )
            self.assertEqual(login.status_code, 200)
            tok = login.json()["access_token"]
        headers = {"Authorization": f"Bearer {tok}"}

        def _make_excel():
            df = pd.DataFrame([
                {"Barkod": "8690000000011", "Ürün Adı": "TEKRAR BITEN ILAC", "Stok": 0},
                {"Barkod": "8690000000022", "Ürün Adı": "GIZLENECEK ILAC", "Stok": 0},
            ])
            buf = io.BytesIO()
            df.to_excel(buf, index=False)
            return buf.getvalue()

        # 1) Hide one product
        r_hide = self.client.post(
            "/api/stock/ignored",
            json={"barcode": "8690000000022", "product_name": "GIZLENECEK ILAC"},
            headers=headers,
        )
        self.assertEqual(r_hide.status_code, 200)
        hidden_key = r_hide.json()["item"]["item_key"]

        # 2) Upload Excel twice so TEKRAR BITEN ILAC hits zero 2 times
        for _ in range(2):
            r_up = self.client.post(
                "/api/stock/analyze",
                files={"file": ("gunluk.xlsx", _make_excel(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
                data={"low_stock_threshold": "3"},
                headers=headers,
            )
            self.assertEqual(r_up.status_code, 200)
            names = [i["product_name"] for i in r_up.json()["order_list"]]
            self.assertIn("TEKRAR BITEN ILAC", names)
            self.assertNotIn("GIZLENECEK ILAC", names)

        # 3) Check smart threshold suggestion appears for TEKRAR BITEN ILAC
        r_sug = self.client.get("/api/stock/threshold-suggestions?default_threshold=3", headers=headers)
        self.assertEqual(r_sug.status_code, 200)
        sug_items = r_sug.json()["items"]
        match = [s for s in sug_items if s["product_name"] == "TEKRAR BITEN ILAC"]
        self.assertEqual(len(match), 1)
        self.assertGreater(match[0]["suggested_threshold"], 3)

        # 4) Apply threshold & verify it clears from suggestions
        r_app = self.client.post(
            "/api/stock/threshold-suggestions/apply",
            json={"item_key": match[0]["item_key"], "threshold": match[0]["suggested_threshold"]},
            headers=headers,
        )
        self.assertEqual(r_app.status_code, 200)

        # 5) Restore hidden product
        r_del = self.client.delete(f"/api/stock/ignored?item_key={hidden_key}", headers=headers)
        self.assertEqual(r_del.status_code, 200)

if __name__ == "__main__":
    unittest.main()