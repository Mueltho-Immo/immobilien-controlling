"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

function toNumber(v: FormDataEntryValue | null): number {
  const s = String(v ?? "").trim().replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export async function zahlungBuchen(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const tenancyId = String(formData.get("tenancy_id") ?? "");
  const year = Number(formData.get("year"));
  const month = Number(formData.get("month"));
  const amount = toNumber(formData.get("amount"));
  const paidDate = String(formData.get("paid_date") ?? "");
  const notes = String(formData.get("notes") ?? "").trim() || null;
  const back = `/mieten?monat=${year}-${String(month).padStart(2, "0")}`;

  if (!tenancyId || !year || !month || !(amount > 0) || !paidDate) {
    redirect(`${back}&fehler=${encodeURIComponent("Bitte Betrag und Datum prüfen.")}`);
  }

  const { data: ten } = await supabase
    .from("tenancies")
    .select("organization_id, cold_rent, service_charge_advance")
    .eq("id", tenancyId)
    .maybeSingle();

  if (!ten) {
    redirect(`${back}&fehler=${encodeURIComponent("Mietverhältnis nicht gefunden.")}`);
  }

  // Mietänderung, die im abgerechneten Monat gilt. Der Monatsletzte ist der
  // Stichtag, damit eine Änderung zum 01.12. erst ab Dezember greift.
  const monatsletzter = new Date(year, month, 0);
  const stichtag = [
    monatsletzter.getFullYear(),
    String(monatsletzter.getMonth() + 1).padStart(2, "0"),
    String(monatsletzter.getDate()).padStart(2, "0"),
  ].join("-");

  const { data: ch } = await supabase
    .from("rent_changes")
    .select("valid_from, cold_rent, service_charge_advance")
    .eq("tenancy_id", tenancyId)
    .lte("valid_from", stichtag)
    .order("valid_from", { ascending: false })
    .limit(1);

  const cold = Number(ch?.[0]?.cold_rent ?? ten.cold_rent ?? 0);
  const adv = Number(
    ch?.[0]?.service_charge_advance ?? ten.service_charge_advance ?? 0
  );

  const { data: bisher } = await supabase
    .from("rent_payments")
    .select("amount, kind")
    .eq("tenancy_id", tenancyId)
    .eq("year", year)
    .eq("month", month);

  const r2 = (n: number) => Math.round(n * 100) / 100;
  const sum = (k: string) =>
    (bisher ?? [])
      .filter((p) => p.kind === k)
      .reduce((s, p) => s + Number(p.amount ?? 0), 0);

  const teile: { kind: string; amount: number }[] = [];

  // Noch offen sind die Sollwerte abzüglich dessen, was schon gebucht ist.
  const offenKalt = Math.max(0, r2(cold - sum("kaltmiete")));
  const offenNk = Math.max(0, r2(adv - sum("nebenkosten")));
  const offenGesamt = r2(offenKalt + offenNk);

  // Verteilt die Zahlung im Verhältnis der beiden offenen Sollbeträge.
  // Bei 314/90 Soll und 404 Zahlung ergibt das genau 314,00 und 90,00.
  if (offenGesamt > 0) {
    const anteilIst = Math.min(amount, offenGesamt);
    const kaltAnteil = r2((anteilIst * offenKalt) / offenGesamt);
    const nkAnteil = r2(anteilIst - kaltAnteil);

    if (kaltAnteil > 0) teile.push({ kind: "kaltmiete", amount: kaltAnteil });
    if (nkAnteil > 0) teile.push({ kind: "nebenkosten", amount: nkAnteil });

    const rest = r2(amount - anteilIst);
    if (rest > 0) teile.push({ kind: "nachzahlung", amount: rest });
  } else {
    teile.push({ kind: "nachzahlung", amount: r2(amount) });
  }

  const { error } = await supabase.from("rent_payments").insert(
    teile.map((t) => ({
      organization_id: ten.organization_id,
      tenancy_id: tenancyId,
      year,
      month,
      due_date: `${year}-${String(month).padStart(2, "0")}-01`,
      paid_date: paidDate,
      amount: t.amount,
      kind: t.kind,
      notes,
      created_by: user.id,
    }))
  );

  if (error) {
    redirect(`${back}&fehler=${encodeURIComponent(error.message)}`);
  }

  revalidatePath("/mieten");
  redirect(back);
}
