"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

function zahl(wert: FormDataEntryValue | null) {
  const n = Number(String(wert ?? "").trim().replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
}

export async function zaehlerAnlegen(formData: FormData) {
  const supabase = await createClient();
  const propertyId = String(formData.get("property_id"));
  const name = String(formData.get("name") ?? "").trim();
  const art = String(formData.get("art"));
  const ebene = String(formData.get("ebene"));
  const meterNo = String(formData.get("meter_no") ?? "").trim() || null;
  const unitLabel = art === "strom" ? "kWh" : art === "gas" ? "kWh" : "m³";
  const unitIds = formData.getAll("unit_ids").map(String);

  if (!name) throw new Error("Bitte eine Bezeichnung eingeben.");

  const { data: meter, error } = await supabase
    .from("meters")
    .insert({
      property_id: propertyId,
      name,
      art,
      ebene,
      meter_no: meterNo,
      unit_label: unitLabel,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);

  if (unitIds.length > 0) {
    const schluessel = ebene === "wohnung" ? "direkt" : "flaeche";
    const { error: e2 } = await supabase.from("meter_units").insert(
      unitIds.map((unit_id) => ({
        meter_id: meter.id,
        unit_id,
        schluessel,
      }))
    );
    if (e2) throw new Error(e2.message);
  }

  revalidatePath(`/immobilien/${propertyId}/zaehler`);
}

export async function standErfassen(formData: FormData) {
  const supabase = await createClient();
  const propertyId = String(formData.get("property_id"));
  const meterId = String(formData.get("meter_id"));
  const readDate = String(formData.get("read_date"));
  const value = zahl(formData.get("value"));
  const note = String(formData.get("note") ?? "").trim() || null;
  const isExchange = formData.get("is_exchange") === "on";

  if (!meterId || !readDate || Number.isNaN(value)) {
    throw new Error("Bitte Zähler, Datum und Stand korrekt eingeben.");
  }

  const { error } = await supabase.from("meter_readings").insert({
    meter_id: meterId,
    read_date: readDate,
    value,
    is_exchange: isExchange,
    note,
  });
  if (error) throw new Error(error.message);

  revalidatePath(`/immobilien/${propertyId}/zaehler`);
}
