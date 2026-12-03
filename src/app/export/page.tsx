export const instant = false;

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export default async function ExportSeite() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: objekte, error } = await supabase
    .from("properties")
    .select("id, name, city")
    .order("name");

  return (
    <main className="min-h-screen bg-gray-50 p-4 sm:p-8">
      <div className="max-w-3xl mx-auto space-y-6">
        <header>
          <Link href="/" className="text-sm text-gray-600 underline">
            ← zurück zur Übersicht
          </Link>
          <h1 className="text-2xl font-semibold text-gray-900 mt-2">
            Excel-Export
          </h1>
          <p className="text-sm text-gray-600 mt-1">
            Eine Datei pro Objekt mit den Blättern Übersicht, Kosten und
            Mietzahlungen. Die Datei ist ein Abbild vom heutigen Stand.
          </p>
        </header>

        <section className="bg-white rounded-2xl shadow p-6">
          {error && (
            <p className="text-sm text-red-600">
              Fehler beim Laden: {error.message}
            </p>
          )}

          {!error && (!objekte || objekte.length === 0) && (
            <p className="text-sm text-gray-600">Noch kein Objekt vorhanden.</p>
          )}

          {objekte && objekte.length > 0 && (
            <ul className="divide-y divide-gray-100">
              {objekte.map((o) => (
                <li
                  key={o.id}
                  className="py-3 flex items-center justify-between gap-4"
                >
                  <span>
                    <span className="block font-medium text-gray-900">
                      {o.name}
                    </span>
                    <span className="block text-sm text-gray-600">
                      {o.city ?? "ohne Ort"}
                    </span>
                  </span>
                  <a
                    href={`/api/export?objekt=${o.id}`}
                    className="rounded-lg bg-gray-900 text-white px-4 py-2 text-sm font-medium whitespace-nowrap"
                  >
                    Excel herunterladen
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
