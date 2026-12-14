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

Az alkalmazás össze van kötve a **„Tanuló óra”** Supabase felhő-adatbázissal, és **kizárólag a 4 tantárgy eddigi tanult idejét** szinkronizálja PC és telefon között (offline növekmény-gyűjtéssel, Row Level Security védelemmel):

1. A Fókusz Óra felületén nyisd le a **„Szinkronkód megadása / kapcsolat beállítása”** panelt.
2. Írj be egy tetszőleges saját **titkos szinkronkódot** (pl. `marci-tanulas-2026`), majd kattints a **💾 Szinkron bekapcsolása** gombra.
3. **Telefon összekötése:** Nyisd meg a telefonodon a `https://marcimike.github.io/Tanulas_seged/` oldalt és írd be ugyanazt a szinkronkódot — VAGY kattints a PC-n a **„📱 Párosító link másolása”** gombra, és nyisd meg az átküldött linket a telefonodon az azonnali 1-érintéses párosításhoz!
4. *(Saját külön Supabase projekt indításához a [supabase_setup.sql](./supabase_setup.sql) szkript bármikor lefuttatható egy új projekt SQL Editorában, az URL és Publishable kulcs pedig a Haladó menüben átírható.)*
