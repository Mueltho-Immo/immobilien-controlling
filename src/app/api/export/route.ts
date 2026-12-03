import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const EURO = '#,##0.00 "€"';

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function datum(v: unknown): Date | null {
  if (!v) return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

function eins<T>(w: T | T[] | null | undefined): T | null {
  if (w === null || w === undefined) return null;
  return Array.isArray(w) ? (w[0] ?? null) : w;
}

function kopf(blatt: ExcelJS.Worksheet) {
  const z = blatt.getRow(1);
  z.font = { bold: true, color: { argb: "FFFFFFFF" } };
  z.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF111827" } };
  blatt.views = [{ state: "frozen", ySplit: 1 }];
  blatt.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: blatt.columnCount },
  };
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Nicht angemeldet", { status: 401 });

  const objektId = new URL(request.url).searchParams.get("objekt") ?? "";
  if (!objektId) return new NextResponse("Objekt fehlt", { status: 400 });

  const { data: objekt } = await supabase
    .from("properties")
    .select("*")
    .eq("id", objektId)
    .maybeSingle();
  if (!objekt) return new NextResponse("Objekt nicht gefunden", { status: 404 });

  const o = objekt as Record<string, unknown>;
  const objektName = String(o.name ?? "Objekt");

  const wb = new ExcelJS.Workbook();
  wb.creator = "Immobilien-Controlling";
  wb.created = new Date();

  // ---------- Übersicht ----------
  const bu = wb.addWorksheet("Übersicht");
  bu.columns = [
    { header: "Kennzahl", key: "k", width: 36 },
    { header: "Wert", key: "w", width: 24 },
  ];
  bu.addRow({ k: "Objekt", w: objektName });
  bu.addRow({ k: "Ort", w: String(o.city ?? "") });
  bu.addRow({ k: "Kaufpreis", w: num(o.purchase_price) });
  bu.addRow({ k: "Aktueller Wert", w: num(o.current_value) });
  bu.addRow({ k: "Eigenkapital", w: num(o.equity) });
  bu.addRow({
    k: "Kosten gesamt (nur aktive Buchungen)",
    w: { formula: 'SUMIFS(Kosten!I:I,Kosten!N:N,"aktiv")' },
  });
  bu.addRow({
    k: "Mieteinnahmen gesamt (ohne Kaution)",
    w: { formula: 'SUMIF(Mietzahlungen!C:C,"<>kaution",Mietzahlungen!D:D)' },
  });
  bu.addRow({ k: "Stand", w: new Date() });

  bu.eachRow((zeile, nr) => {
    if (nr === 1) return;
    const beschriftung = String(zeile.getCell(1).value ?? "");
    const wert = zeile.getCell(2);
    if (
      beschriftung === "Kaufpreis" ||
      beschriftung === "Aktueller Wert" ||
      beschriftung === "Eigenkapital" ||
      beschriftung.startsWith("Kosten gesamt") ||
      beschriftung.startsWith("Mieteinnahmen")
    ) {
      wert.numFmt = EURO;
    }
    if (beschriftung === "Stand") wert.numFmt = "dd.mm.yyyy hh:mm";
  });

  kopf(bu);
  bu.autoFilter = undefined;

  // ---------- Kosten ----------
  const { data: kosten, error: kFehler } = await supabase
    .from("expenses")
    .select(
      "invoice_date, supplier, invoice_number, description, net_amount, vat_rate, gross_amount, interest_amount, principal_amount, payment_status, payment_date, status, reversed_at, reversal_reason, recurring_cost_id, expense_categories(name)"
    )
    .eq("property_id", objektId)
    .order("invoice_date", { ascending: false });

  const bk = wb.addWorksheet("Kosten");
  bk.columns = [
    { header: "Rechnungsdatum", key: "datum", width: 18 },
    { header: "Kategorie", key: "kat", width: 30 },
    { header: "Lieferant", key: "lief", width: 24 },
    { header: "Rechnungsnr.", key: "nr", width: 20 },
    { header: "Beschreibung", key: "besch", width: 30 },
    { header: "Netto", key: "netto", width: 14 },
    { header: "USt-Satz %", key: "satz", width: 11 },
    { header: "Zinsanteil", key: "zins", width: 14 },
    { header: "Brutto", key: "brutto", width: 14 },
    { header: "Tilgungsanteil", key: "tilg", width: 14 },
    { header: "Zahlung", key: "zahl", width: 12 },
    { header: "Zahlungsdatum", key: "zdatum", width: 18 },
    { header: "Dauerbuchung", key: "dauer", width: 13 },
    { header: "Status", key: "status", width: 12 },
    { header: "Storniert am", key: "storno", width: 16 },
    { header: "Stornogrund", key: "grund", width: 24 },
  ];
  if (kFehler) bk.addRow({ datum: "Fehler beim Laden: " + kFehler.message });
  for (const e of kosten ?? []) {
    bk.addRow({
      datum: datum(e.invoice_date),
      kat: eins(e.expense_categories)?.name ?? "",
      lief: e.supplier ?? "",
      nr: e.invoice_number ?? "",
      besch: e.description ?? "",
      netto: num(e.net_amount),
      satz: num(e.vat_rate),
      zins: num(e.interest_amount),
      brutto: num(e.gross_amount),
      tilg: num(e.principal_amount),
      zahl: e.payment_status ?? "",
      zdatum: datum(e.payment_date),
      dauer: e.recurring_cost_id ? "ja" : "",
      status: e.status === "reversed" ? "storniert" : "aktiv",
      storno: datum(e.reversed_at),
      grund: e.reversal_reason ?? "",
    });
  }
  for (const k of ["datum", "zdatum", "storno"]) bk.getColumn(k).numFmt = "dd.mm.yyyy";
  for (const k of ["netto", "brutto", "zins", "tilg"]) bk.getColumn(k).numFmt = EURO;
  kopf(bk);

  // ---------- Mietzahlungen (units -> tenancies -> rent_payments) ----------
  const bm = wb.addWorksheet("Mietzahlungen");
  bm.columns = [
    { header: "Jahr", key: "jahr", width: 8 },
    { header: "Monat", key: "monat", width: 8 },
    { header: "Art", key: "art", width: 16 },
    { header: "Betrag", key: "betrag", width: 14 },
    { header: "Fällig", key: "faellig", width: 14 },
    { header: "Gezahlt", key: "gezahlt", width: 14 },
  ];

  let hinweis: string | null = null;
  let vertragIds: string[] = [];

  const { data: einheiten, error: eFehler } = await supabase
    .from("units")
    .select("id")
    .eq("property_id", objektId);

  if (eFehler) {
    hinweis = "Einheiten nicht ladbar: " + eFehler.message;
  } else if ((einheiten ?? []).length > 0) {
    const { data: vertraege, error: vFehler } = await supabase
      .from("tenancies")
      .select("id")
      .in(
        "unit_id",
        (einheiten ?? []).map((x) => x.id as string)
      );
    if (vFehler) hinweis = "Mietverträge nicht ladbar: " + vFehler.message;
    else vertragIds = (vertraege ?? []).map((x) => x.id as string);
  }

  if (hinweis) {
    bm.addRow({ jahr: hinweis });
  } else if (vertragIds.length > 0) {
    const { data: zahlungen, error: mFehler } = await supabase
      .from("rent_payments")
      .select("year, month, kind, amount, due_date, paid_date")
      .in("tenancy_id", vertragIds)
      .order("year", { ascending: false })
      .order("month", { ascending: false });

    if (mFehler) {
      bm.addRow({ jahr: "Zahlungen nicht ladbar: " + mFehler.message });
    }

    for (const p of zahlungen ?? []) {
      bm.addRow({
        jahr: num(p.year),
        monat: num(p.month),
        art: p.kind ?? "",
        betrag: num(p.amount),
        faellig: datum(p.due_date),
        gezahlt: datum(p.paid_date),
      });
    }
  }
  bm.getColumn("betrag").numFmt = EURO;
  for (const k of ["faellig", "gezahlt"]) bm.getColumn(k).numFmt = "dd.mm.yyyy";
  kopf(bm);

  const puffer = await wb.xlsx.writeBuffer();
  const heute = new Date().toISOString().slice(0, 10);
  const sauber =
    objektName.replace(/[^a-zA-Z0-9äöüÄÖÜß_-]+/g, "-").replace(/^-+|-+$/g, "") ||
    "objekt";

  return new NextResponse(puffer as ArrayBuffer, {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${sauber}-${heute}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
