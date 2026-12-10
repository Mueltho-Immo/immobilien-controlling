export const instant = false;

import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { standErfassen, zaehlerAnlegen } from "./actions";

function zahl(wert: number, stellen = 1) {
  return wert.toLocaleString("de-DE", {
    minimumFractionDigits: 0,
    maximumFractionDigits: stellen,
  });
}

const artName: Record<string, string> = {
  strom: "Strom",
  wasser: "Wasser",
  gas: "Gas",
};

export default async function Zaehler(props: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await props.params;
  const supabase = await createClient();

  const { data: immo } = await supabase
    .from("properties")
    .select("id, name")
    .eq("id", id)
    .maybeSingle();
  if (!immo) notFound();

  const { data: einheiten } = await supabase
    .from("units")
    .select("id, label, area_sqm")
    .eq("property_id", id)
    .order("label");

  const { data: meters, error } = await supabase
    .from("meters")
    .select("id, name, art, meter_no, unit_label, ebene")
    .eq("property_id", id)
    .order("name");

  const meterIds = (meters ?? []).map((m) => m.id);

  const { data: zuordnung } = meterIds.length
    ? await supabase
        .from("meter_units")
        .select("meter_id, unit_id, schluessel")
        .in("meter_id", meterIds)
    : { data: [] };

  const { data: ablesungen } = meterIds.length
    ? await supabase
        .from("meter_readings")
        .select("id, meter_id, read_date, value, is_exchange, note")
        .in("meter_id", meterIds)
        .order("read_date", { ascending: false })
        .order("created_at", { ascending: false })
    : { data: [] };

  const heute = new Date().toISOString().slice(0, 10);
  const einheitMap = new Map((einheiten ?? []).map((e) => [e.id, e]));

  const karten = (meters ?? []).map((m) => {
    const stande = (ablesungen ?? []).filter((a) => a.meter_id === m.id);
    const letzter = stande[0];
    const vorher = stande[1];
    let verbrauch: number | null = null;
    let hinweis = "";
    if (letzter && vorher) {
      if (letzter.is_exchange) {
        hinweis = "Zählertausch, kein Verbrauch berechnet";
      } else {
        verbrauch = Number(letzter.value) - Number(vorher.value);
        if (verbrauch < 0) {
          hinweis = "Stand niedriger als die Ablesung davor, bitte prüfen";
          verbrauch = null;
        }
      }
    } else if (letzter) {
      hinweis = "Erst eine Ablesung, Verbrauch folgt mit der nächsten";
    }

    const zeilen = (zuordnung ?? []).filter((z) => z.meter_id === m.id);
    const flaecheGesamt = zeilen
      .filter((z) => z.schluessel === "flaeche")
      .reduce((s, z) => s + Number(einheitMap.get(z.unit_id)?.area_sqm ?? 0), 0);

    const verteilung = zeilen.map((z) => {
      const e = einheitMap.get(z.unit_id);
      const flaeche = Number(e?.area_sqm ?? 0);
      let anteil: number | null = null;
      let prozent: number | null = null;
      if (verbrauch !== null) {
        if (z.schluessel === "direkt") {
          anteil = verbrauch;
          prozent = 100;
        } else if (flaecheGesamt > 0) {
          prozent = (flaeche / flaecheGesamt) * 100;
          anteil = (verbrauch * flaeche) / flaecheGesamt;
        }
      }
      return { label: e?.label ?? "?", flaeche, schluessel: z.schluessel, anteil, prozent };
    });

    return { m, letzter, vorher, verbrauch, hinweis, verteilung, stande };
  });

  return (
    <main className="min-h-screen bg-gray-50 p-4 sm:p-8">
      <div className="max-w-2xl mx-auto space-y-6">
        <header>
          <Link href={`/immobilien/${id}`} className="text-sm text-gray-600 underline">
            ← zurück zu {immo.name}
          </Link>
          <h1 className="text-2xl font-semibold text-gray-900 mt-2">Zähler</h1>
        </header>

        {error && (
          <p className="text-sm text-red-600">Fehler beim Laden: {error.message}</p>
        )}

        {karten.length === 0 && !error && (
          <section className="bg-white rounded-2xl shadow p-6">
            <p className="text-sm text-gray-600">Noch kein Zähler angelegt.</p>
          </section>
        )}

        {karten.map(({ m, letzter, verbrauch, hinweis, verteilung }) => (
          <section key={m.id} className="bg-white rounded-2xl shadow p-6 space-y-3">
            <div className="flex justify-between gap-4">
              <div>
                <h2 className="text-lg font-medium text-gray-900">{m.name}</h2>
                <p className="text-sm text-gray-600">
                  {artName[m.art]} · {m.ebene === "haus" ? "Hauszähler" : "Wohnungszähler"}
                  {m.meter_no ? ` · Nr. ${m.meter_no}` : ""}
                </p>
              </div>
              <div className="text-right text-sm">
                {letzter ? (
                  <>
                    <p className="font-medium text-gray-900">
                      {zahl(Number(letzter.value), 3)} {m.unit_label}
                    </p>
                    <p className="text-gray-600">
                      am {new Date(letzter.read_date).toLocaleDateString("de-DE")}
                    </p>
                  </>
                ) : (
                  <p className="text-gray-600">keine Ablesung</p>
                )}
              </div>
            </div>

            {verbrauch !== null && (
              <p className="text-sm text-gray-900">
                Verbrauch seit der letzten Ablesung:{" "}
                <strong>
                  {zahl(verbrauch, 3)} {m.unit_label}
                </strong>
              </p>
            )}
            {hinweis && <p className="text-sm text-amber-700">{hinweis}</p>}

            {verteilung.length > 0 && (
              <ul className="divide-y divide-gray-100 text-sm">
                {verteilung.map((v, i) => (
                  <li key={i} className="py-2 flex justify-between gap-4">
                    <span className="text-gray-900">
                      {v.label}
                      <span className="text-gray-500">
                        {v.schluessel === "direkt"
                          ? " · direkt"
                          : ` · ${zahl(v.flaeche, 2)} m²`}
                      </span>
                    </span>
                    <span className="text-gray-700">
                      {v.anteil !== null
                        ? `${zahl(v.anteil, 3)} ${m.unit_label}` +
                          (v.schluessel === "flaeche" && v.prozent !== null
                            ? ` (${zahl(v.prozent, 1)} %)`
                            : "")
                        : "–"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}

        {karten.length > 0 && (
          <section className="bg-white rounded-2xl shadow p-6">
            <h2 className="text-lg font-medium text-gray-900 mb-4">Stand erfassen</h2>
            <form action={standErfassen} className="space-y-3">
              <input type="hidden" name="property_id" value={id} />
              <label className="block text-sm text-gray-700">
                Zähler
                <select
                  name="meter_id"
                  required
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900"
                >
                  {karten.map(({ m }) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm text-gray-700">
                Datum
                <input
                  type="date"
                  name="read_date"
                  defaultValue={heute}
                  required
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900"
                />
              </label>
              <label className="block text-sm text-gray-700">
                Zählerstand
                <input
                  name="value"
                  inputMode="decimal"
                  required
                  placeholder="z. B. 12345,6"
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900"
                />
              </label>
              <label className="block text-sm text-gray-700">
                Notiz (optional)
                <input
                  name="note"
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900"
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" name="is_exchange" />
                Neuer Zähler eingebaut (Zählertausch), Stand ist der Anfangsstand
              </label>
              <button className="rounded-lg bg-gray-900 text-white px-4 py-2 text-sm font-medium">
                Stand speichern
              </button>
            </form>
          </section>
        )}

        <section className="bg-white rounded-2xl shadow p-6">
          <h2 className="text-lg font-medium text-gray-900 mb-4">Zähler anlegen</h2>
          <form action={zaehlerAnlegen} className="space-y-3">
            <input type="hidden" name="property_id" value={id} />
            <label className="block text-sm text-gray-700">
              Bezeichnung
              <input
                name="name"
                required
                placeholder="z. B. Strom Allgemein"
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900"
              />
            </label>
            <label className="block text-sm text-gray-700">
              Art
              <select
                name="art"
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900"
              >
                <option value="strom">Strom (kWh)</option>
                <option value="wasser">Wasser (m³)</option>
                <option value="gas">Gas (kWh)</option>
              </select>
            </label>
            <label className="block text-sm text-gray-700">
              Ebene
              <select
                name="ebene"
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900"
              >
                <option value="haus">Hauszähler (Verteilung nach Wohnfläche)</option>
                <option value="wohnung">Wohnungszähler (direkt, genau eine Einheit)</option>
              </select>
            </label>
            <label className="block text-sm text-gray-700">
              Zählernummer (optional)
              <input
                name="meter_no"
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900"
              />
            </label>
            <fieldset className="text-sm text-gray-700">
              <legend className="mb-1">Zugeordnete Einheiten</legend>
              <p className="text-gray-500 mb-2">
                Hauszähler: alle Einheiten ankreuzen. Wohnungszähler: nur die eine Einheit.
              </p>
              {(einheiten ?? []).map((e) => (
                <label key={e.id} className="flex items-center gap-2 py-1">
                  <input type="checkbox" name="unit_ids" value={e.id} />
                  {e.label}
                  {e.area_sqm ? ` (${e.area_sqm} m²)` : " (keine Fläche hinterlegt)"}
                </label>
              ))}
            </fieldset>
            <button className="rounded-lg bg-gray-900 text-white px-4 py-2 text-sm font-medium">
              Zähler anlegen
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
