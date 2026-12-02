# A4 — Frontend

Ez a mappa a Next.js alkalmazás szinkronizált példánya. Ugyanazt a szigettérképes felületet, API-klienst, képi elemeket és fejlesztői beállításokat tartalmazza, mint a projekt gyökérmappájában található frontend.

A javasolt munkafolyamat: a frontend indítása ebből a mappából. Nyiss itt egy terminált, majd futtasd az `npm ci` és az `npm run dev` parancsokat. Ne futtass egyszerre két Next.js fejlesztői szervert.

Az ASP.NET Core API-t külön kell elindítani a projekt gyökérmappájából:

```powershell
dotnet restore .\backend\backend.csproj
dotnet run --project .\backend\backend.csproj --launch-profile http
```

A frontend indítása előtt ellenőrizd, hogy az API elérhető-e a `http://localhost:5010/health` címen. A böngészőből futó alkalmazás alapértelmezés szerint a `http://localhost:5010` címet használja. Ha az API másik címen fut, állítsd be a `NEXT_PUBLIC_API_BASE_URL` értékét a `.env.local` fájlban.
