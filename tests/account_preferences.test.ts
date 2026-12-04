import { countries, countryOptions, countrySearchKey } from '../src/i18n/countries';
import { test, expect } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { languages, accountMessages, timezoneLabel } from "../src/i18n/account";
const owner = "11111111-1111-4111-8111-111111111111";
const admin = "22222222-2222-4222-8222-222222222222";
const outsider = "33333333-3333-4333-8333-333333333333";
const business = "44444444-4444-4444-8444-444444444444";
test("business preferences enforce owner-only RLS and RPC guard; help quota is atomic and private", async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE SCHEMA private;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 CREATE TABLE auth.users(id uuid primary key);
 INSERT INTO auth.users VALUES ('${owner}'),('${admin}'),('${outsider}');
 CREATE TABLE public.businesses(id uuid primary key,name text,currency text,timezone text);
 CREATE TABLE public.business_members(business_id uuid,user_id uuid,role text);
 INSERT INTO businesses VALUES ('${business}','Test','DOP','America/Santo_Domingo');
 INSERT INTO business_members VALUES ('${business}','${owner}','owner'),('${business}','${admin}','admin');
 ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
 CREATE POLICY readable ON businesses FOR SELECT TO authenticated USING (true);
 CREATE POLICY manageable ON businesses FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
 GRANT USAGE ON SCHEMA public,private,auth TO authenticated,anon;
 GRANT SELECT,UPDATE ON businesses TO authenticated;
 GRANT SELECT ON business_members TO authenticated;
 CREATE FUNCTION public.legacy_update() RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ UPDATE businesses SET currency='EUR' $$;`);
    await db.exec(
      readFileSync(
        "supabase/migrations/20261203212547_account_preferences_and_help.sql",
        "utf8",
      ),
    );
    await db.exec(readFileSync('supabase/migrations/20261203213910_expanded_languages.sql','utf8'));
    const asUser = async (id: string, query: string) =>
      db.transaction(async (tx) => {
        await tx.exec(
          `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${id}',true);`,
        );
        return tx.query(query);
      });
    for (const {code} of languages) {
      expect((await asUser(owner, `UPDATE businesses SET language='${code}' RETURNING language`)).rows).toEqual([{language:code}]);
    }
    expect(
      (
        await asUser(
          owner,
          "UPDATE businesses SET language='pt',currency='BRL',timezone='America/Sao_Paulo' RETURNING language",
        )
      ).rows,
    ).toEqual([{ language: "pt" }]);
    for (const id of [admin, outsider]) {
      expect(
        (await asUser(id, "UPDATE businesses SET language='en' RETURNING id"))
          .rows,
      ).toHaveLength(0);
      await expect(asUser(id, "SELECT public.legacy_update()")).rejects.toThrow(
        "Only the business owner",
      );
    }
    await expect(
      asUser(owner, "UPDATE businesses SET language='xx'"),
    ).rejects.toThrow();
    await expect(
      asUser(owner, "UPDATE businesses SET timezone='Invalid/Zone'"),
    ).rejects.toThrow();
    for (let i = 0; i < 30; i++)
      expect(
        (await asUser(owner, "SELECT public.consume_help_request() AS allowed"))
          .rows[0],
      ).toEqual({ allowed: true });
    expect(
      (await asUser(owner, "SELECT public.consume_help_request() AS allowed"))
        .rows[0],
    ).toEqual({ allowed: false });
    expect(
      (await asUser(admin, "SELECT public.consume_help_request() AS allowed"))
        .rows[0],
    ).toEqual({ allowed: true });
    await expect(
      asUser(owner, "SELECT * FROM private.help_request_limits"),
    ).rejects.toThrow();
    await expect(
      db.transaction(async (tx) => {
        await tx.exec("SET LOCAL ROLE anon");
        await tx.query("SELECT public.consume_help_request()");
      }),
    ).rejects.toThrow();
    await db.exec(
      "UPDATE private.help_request_limits SET window_start=now()-interval '2 hours'",
    );
    expect(
      (await asUser(owner, "SELECT public.consume_help_request() AS allowed"))
        .rows[0],
    ).toEqual({ allowed: true });
  } finally {
    await db.close();
  }
});
test("timezone labels include localized city names and current DST offset", () => {
  expect(
    timezoneLabel("America/Santo_Domingo", "es", new Date("2026-01-01")),
  ).toBe("América/Santo Domingo (UTC-4)");
  expect(
    timezoneLabel("America/New_York", "en", new Date("2026-01-01")),
  ).toContain("UTC-5");
  expect(
    timezoneLabel("America/New_York", "en", new Date("2026-07-01")),
  ).toContain("UTC-4");
});

test('country catalog and language dictionaries are complete and retain saved countries',()=>{
 expect(countries).toHaveLength(249);
 expect(new Set(countries.map(c=>c.code)).size).toBe(249);
 expect(countryOptions('Otro')[0].name).toBe('Otro');
 expect(countryOptions('República Dominicana')).toHaveLength(249);
 expect(countrySearchKey('México')).toBe('mexico');
 for(const {code} of languages) expect(Object.keys(accountMessages[code])).toEqual(Object.keys(accountMessages.es));
});
