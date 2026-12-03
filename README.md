# Verbale di campo

App da tablet per il **verbale di prelievo e accettazione campioni**: si compila in
campo, raccoglie la firma del tecnico e quella del cliente, si blocca alla chiusura e
produce il PDF firmato e un file dati che Claude registra in Elaboranet
(skill `registra-verbali-elaboranet`).

## Come funziona

1. **Cliente e sopralluogo** → **Campioni** (contenitori, misure in campo, sicurezza)
   → **Accettazione** (trasporto, esito, riserve, dichiarazioni) → **Firme** →
   **Chiusura e invio**.
2. Le firme si possono raccogliere solo a dati completi. Ogni firma sottoscrive
   l'impronta dei dati di quel momento: se dopo si cambia un dato la firma scade e va
   ripetuta.
3. **Chiudi e blocca**: il verbale non è più modificabile e riceve l'impronta SHA-256 di
   dati e firme, stampata sul PDF. Un errore si corregge annullando il verbale (resta
   in elenco con il motivo) e facendone uno nuovo.
4. **Condividi PDF e dati** → cartella di Google Drive `Verbali campo/da registrare`.
   Da lì Claude li controlla e li riporta in Elaboranet.

Numerazione: `001/A/26` = progressivo / sigla del tablet / anno. Ogni tablet ha la sua
sigla (Impostazioni), così i numeri non si sovrappongono.

Funziona **senza rete**: i verbali restano nel tablet (IndexedDB del browser) finché non
si condividono. Non si cancellano: si annullano.

## File

| File | Contenuto |
|---|---|
| `index.html`, `app.css`, `app.js` | L'app, senza dipendenze esterne a parte jsPDF |
| `vendor/jspdf.umd.min.js` | jsPDF 2.5.2 (licenza MIT, `vendor/jspdf-LICENSE.txt`) |
| `sw.js`, `manifest.webmanifest`, `icona.svg` | Installazione sul tablet e funzionamento offline. **Cambiare `VERSIONE` in `sw.js` a ogni aggiornamento** |

## Pubblicazione sul tablet

Per installarla («Aggiungi a schermata Home») e usarla offline l'app va servita in
**HTTPS** da un indirizzo stabile; la prima apertura richiede la rete, poi lavora anche
senza. In sviluppo: `python -m http.server 8765` in questa cartella e
`http://localhost:8765`.

Indirizzo pubblicato (GitHub Pages, repository pubblico `Salvatore-1975/verbale-campo`):
**https://salvatore-1975.github.io/verbale-campo/**

### Aggiornare l'app pubblicata

Su questo notebook Smart App Control blocca `libcurl-4.dll` di Git, quindi `git push`
non funziona. Si carica con le API di GitHub attraverso `gh` (dopo aver fatto il commit
e cambiato `VERSIONE` in `sw.js`):

```powershell
.\pubblica.ps1 -Cartella C:\Progetti\verbale-campo -Repo Salvatore-1975/verbale-campo -Messaggio "descrizione della modifica"
```
