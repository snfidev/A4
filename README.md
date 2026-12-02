# A4

Az A4 egy játékos, szigetekre épülő műszakkövető alkalmazás. A Next.js felület a `frontend/` mappában, az ASP.NET Core API és az SQLite-adatbázis a `backend/` mappában található.

## Szükséges eszközök

- Node.js 20.9 vagy újabb
- .NET 10 SDK

## Helyi indítás

Nyiss két PowerShell-terminált a kicsomagolt `A4` mappában.

### 1. terminál — háttérszolgáltatás

```powershell
dotnet restore .\backend\backend.csproj
dotnet run --project .\backend\backend.csproj --launch-profile http
```

Az API alapértelmezés szerint a `http://localhost:5010` címen fut. Az elérhetőség itt ellenőrizhető: `http://localhost:5010/health`.

### 2. terminál — felhasználói felület

```powershell
cd .\frontend
npm ci
npm run dev
```

A felület a `http://localhost:3000` címen nyitható meg.

A frontend alapértelmezés szerint a `http://localhost:5010` címen keresi az API-t. Más cím használatához másold le a `frontend/.env.example` fájlt `frontend/.env.local` néven, majd állítsd be a `NEXT_PUBLIC_API_BASE_URL` értékét.

## Műszakrend és szigetek

Az A4 három, egyenként nyolcórás műszakkal számol: **06:00–14:00**, **14:00–22:00** és **22:00–06:00**. A műszakindítás csak az adott műszak kezdetét követő a műszak teljes 8 órás időszakaben lehetséges. Ezt a szabályt a backend is ellenőrzi.

A nyolc sziget a műszak nyolc óráját jelképezi. Egy sziget a hozzá tartozó óra kezdetén válik elérhetővé. Például a 13:00–14:00 közötti óra szigete 13:00-kor nyílik meg. A megnyílt szigetek a műszak végéig bármikor megnyithatók és módosíthatók, így egy korábbi óra adata utólag is javítható. A még el nem kezdődött órák szigetei továbbra is zárolva maradnak. A műszak lezárása után az adatok már nem módosíthatók.

Óránként 0–15 000 közötti termelési mennyiség rögzíthető. A belső csúszka 0–15 közötti értéket tárol, ahol minden pont 1 000 egységet jelent; a felületen a teljes mennyiség jelenik meg. A jobb oldali folyadéktartály a nyolc óra összesített termelését mutatja, legfeljebb 120 000-ig. A csillagok számítása a rövidített belső érték alapján történik: 1 000–5 000 = 1 csillag, 6 000–10 000 = 2 csillag, 11 000–15 000 = 3 csillag; egy műszakban legfeljebb 24 csillag gyűjthető.

Egy órán belül tervezett és nem tervezett leállás is rögzíthető. Mindkét kiválasztott leállási okhoz külön 1–60 perces időtartamot kell megadni. A leállási okok listája a `LevelMap.tsx` fájlban módosítható a telephely által jóváhagyott kategóriákra.

A műszaknapló az aktív műszakhoz menti a jegyzeteket. Az óránkénti termelési rögzítésnél megadott megjegyzések is ugyanebbe a jegyzetarchívumba kerülnek; a korábbi óramegjegyzések első indításkor automatikusan átkerülnek. A könyvjelzővel válthatsz az írás és a korábbi bejegyzések böngészése között; böngészéskor a könyvjelző toll ikonná változik. Az irányítópulton megtekinthetők a korábbi műszakok, az óránkénti termelési adatok, a csillagok, a leállások és a műszakjegyzetek.

## Adattárolás és adatbázis-frissítés

Első indításkor a backend automatikusan létrehozza a `backend/App_Data/a4.db` SQLite-adatbázist. Helyben ez az elsődleges adattároló. A program induláskor a korábbi A4-adatbázisokhoz hozzáadja az új leállási mezőket, a műszaknapló táblát és a Power Automate eseménysort; a korábbi műszakadatokat nem törli. Verzióváltás előtt készíts biztonsági másolatot az `a4.db` fájlról.

A műszakhatárokat a backend kiszolgáló időzónája határozza meg. Éles környezetben a háttérszolgáltatást a telephely helyi időzónájára kell állítani (Miskolc esetén például `Europe/Budapest`), és a felhasználói gépek órájával szinkronban kell tartani.

## Power Automate és SharePoint

A backend a következő eseményeket teszi várólistára: `shift.started`, `progress.saved`, `note.saved` és `shift.closed`. A `progress.saved` esemény új óránkénti adat rögzítésekor és annak későbbi módosításakor is létrejön. A SharePoint-listában az óránkénti rekordot a `shiftExternalId` + `hourIndex` kulcspár alapján kell létrehozni vagy frissíteni; a `progressKey` mező ugyanezt a stabil kulcsot szöveges formában is tartalmazza. A Power Automate HTTP-trigger URL-jét kizárólag a backendben állítsd be. A hitelesített Flow URL-t soha ne tedd frontend környezeti változóba, és ne töltsd fel a forráskód-tárolóba.

PowerShellben, az A4 gyökérmappájából:

```powershell
$env:PowerAutomate__WebhookUrl = "IDE_MÁSOLHATOD_A_FLOW_HTTP_POST_URL_CÍMÉT"
dotnet run --project .\backend\backend.csproj --launch-profile http
```

A Power Automate HTTP-kérésindítójához használd a `docs/power-automate-trigger-schema.json` sémát. A SharePointban három lista használata javasolt:

- **Shifts** — műszakonként egy sor; egyedi azonosító, a csapat tagjai, kezdési és befejezési idő, lezárás ideje, össztermelés, csillagok és a leállások összesített időtartama.
- **HourlyProgress** — műszakonként és óránként egy sor; legyártott mennyiség, megjegyzés, tervezett és nem tervezett leállási ok és időtartam, frissítés ideje.
- **ShiftNotes** — jegyzetenként egy sor; a műszak egyedi azonosítója, a jegyzet tartalma és létrehozásának ideje.

Az `eventId` mezőt használd az események egyediségének ellenőrzésére. A sorokat stabil kulcsok alapján frissítsd vagy hozd létre: műszaknál az `externalId`, óránkénti adatnál a `shiftExternalId` és `hourIndex` együttese legyen a kulcs. Így az újrapróbált események nem hoznak létre ismétlődő SharePoint-sorokat. A backend átmeneti kézbesítési hiba esetén újrapróbálkozik, és megtartja a még el nem küldött eseményeket.

Jelenleg a SharePoint kimenő szinkronizálási cél, nem kétirányú elsődleges adatforrás. Éles használat előtt szükséges a vállalati környezetben jóváhagyott hosztolás, az A4-felhasználók hitelesítése és jogosultságkezelése, valamint a vállalatra korlátozott Power Automate trigger. Éles adatok összekötése előtt teszteld a listaoszlopokat és a Flow-mezők leképezését egy tesztoldalon.

## Hibaelhárítás: „Failed to fetch”

A „Failed to fetch” azt jelenti, hogy a böngésző nem érte el az API-t. Először indítsd el a backendet, és ellenőrizd a `http://localhost:5010/health` címet. Hagyd futni a háttérszolgáltatás terminálját, majd egy másik terminálban indítsd el a frontendet. A Power Automate csak ezután következik az adatfolyamban, ezért nem tudja megjavítani a nem futó vagy nem elérhető API-kapcsolatot.

## Műszakindítás és jegyzetarchívum

- A műszak a saját, ütemezett 8 órás időablakán belül bármikor elindítható; nincs 55 perces indítási korlát. Például a 06:00-kor kezdődő reggeli műszak 11:00-kor is elindítható.
- A jegyzetarchívum az elmúlt hat hónap műszakjait listázza dátummal és műszakidővel. Műszak kiválasztásakor csak az adott műszak jegyzetei jelennek meg, a kereső is ezen a listán belül keres.
- Az alkalmazás neve: A4.
