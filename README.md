# Fókusz Óra – Tanulást Segítő Webalkalmazás (PWA)

Nagy kijelzős, mobilra és asztali gépre is telepíthető tanulást segítő visszaszámláló óra automatikus tanulás–szünet váltással, nettó tanulási idő számítással és tantárgyankénti tartós mentéssel.

## Főbb funkciók

- **Nagy méretű visszaszámláló óra + pontos helyi idő (`ÓÓ:PP:MM`)**: Távolról és telefonkijelzőről is könnyen leolvasható, másodperc pontosságú kijelző.
- **Állítható időtartamok szigorú korlátokkal**:
  - **Tanulási szakasz**: `20` – `60` perc között szabadon állítható (alapértelmezett: `30` perc).
  - **Szünet szakasz**: `1` – `15` perc között szabadon állítható (alapértelmezett: `5` perc).
- **Automatikus körforgás és többszintű jelzés**:
  - Lejáratkor hangjelzés (Web Audio API dallam), vizuális képernyőjelzés, háttérbeli rendszerértesítés és opcionális magyar nyelvű hangbemondás (TTS) jelez, majd az óra azonnal átvált a következő fázisra.
  - Folyamatos (végtelenített) vagy előre beállított körszámú ismétlés.
- **Pontos nettó tanulási idő és félbeszakítás-könyvelés**:
  - `Pause / Resume` (Szüneteltetés / Folytatás) gomb: az állásidő nem számít bele a tanulási időbe.
  - `Befejezés` (Stop) vagy tantárgyváltás esetén a félbeszakított szakaszban addig letanult másodpercek is pontosan jóváíródnak.
- **4 tantárgy külön naplózása és tartós mentése (`localStorage` + JSON Export/Import)**:
  1. *Szoftvertechnológia*
  2. *Mesterséges Intelligencia*
  3. *Adatbázisok*
  4. *Bevezetés a számításelméletbe*

---

## 1. Indítás helyben (PC-n és helyi Wi-Fi-n telefonról)

A projekt nem igényel külső csomagokat vagy build lépést. A mellékelt Node.js szerverrel egyetlen paranccsal elindítható:

```powershell
node server.mjs
```

*(Alternatívaként Pythonnal is indítható: `python -m http.server 8080`)*

Ezután nyisd meg a böngészőben: `http://localhost:8080` (a konzol kiírja a helyi Wi-Fi IP-címes telefonos linket is).

> **Elérés telefonról ugyanazon a Wi-Fi hálózaton:** Nézd meg a géped helyi IP-címét (`ipconfig` parancs -> IPv4 Address, pl. `192.168.0.15`), majd a telefonod böngészőjében nyisd meg a `http://192.168.0.15:8080` címet!

---

## 2. Online megosztás saját linkkel (1 perc alatt, ingyenesen)

Mivel az alkalmazás tisztán statikus PWA, bármelyik ingyenes statikus tárhelyen azonnal publikálható, így **HTTPS linken keresztül bárhonnan, mobilinternetről is elérhető és telepíthető**:

- **Netlify Drop (leggyorsabb):** Nyisd meg az [app.netlify.com/drop](https://app.netlify.com/drop) oldalt, és húzd be a `Tanulas_seged` mappát — azonnal kapsz egy megosztható `https://...netlify.app` linket.
- **GitHub Pages / Cloudflare Pages / Vercel:** Töltsd fel a mappát egy GitHub repóba, és kapcsold be a GitHub Pages szolgáltatást a `main` ágra (build parancs nem szükséges).

---

## 3. Telepítés telefon kezdőképernyőjére (PWA alkalmazásként)

1. Nyisd meg a megosztott HTTPS linket (`https://marcimike.github.io/Tanulas_seged/`) a telefonod böngészőjében.
2. **Android (Chrome):** Érintsd meg a jobb felső `⋮` menüt -> **„Hozzáadás a kezdőképernyőhöz”** / **„Alkalmazás telepítése”**.
3. **iPhone / iPad (Safari):** Érintsd meg alul a **Megosztás** ikont -> **„Főképernyőhöz adás”**.
4. Az alkalmazás teljes képernyőn, címsor nélkül indul, offline is működik, és bekapcsolt **Kijelző ébren tartása** mellett futás közben nem engedi elsötétülni a kijelzőt.

---

## 4. Tantárgyi tanulási idők felhő-szinkronizációja (Supabase)

Az alkalmazás képes **kizárólag a 4 tantárgy eddigi tanult idejét** automatikusan szinkronizálni PC és telefon között (offline növekmény-gyűjtéssel, adatvesztés nélkül):

1. Hozz létre egy ingyenes projektet a [supabase.com](https://supabase.com) oldalon.
2. A Supabase felületén nyisd meg a bal menüben az **SQL Editor** oldalt, másold be a projektben található `supabase_setup.sql` fájl teljes tartalmát, majd kattints a **Run** gombra.
3. A Supabase **Project Settings -> Data API / API Keys** menüpontból másold ki a **Project URL** és az **anon / publishable key** értéket.
4. A Fókusz Óra felületén nyisd le a **„Supabase kapcsolat beállítása”** panelt, illeszd be az URL-t, az API kulcsot és egy tetszőleges saját **titkos szinkronkódot** (pl. `marci-tanulas-2026`), majd kattints a **Mentés és csatlakozás** gombra.
5. **Telefon összekötése 1 érintéssel:** Kattints a **„📱 Párosító link másolása”** gombra, küldd át magadnak a linket és nyisd meg a telefonodon — minden adat automatikusan beállítódik, és a kulcs azonnal törlődik a címsorból!
