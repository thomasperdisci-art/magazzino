# Magazzino

Sito che legge codici a barre e DataMatrix e scrive tutto in un foglio Google.

## 1. Il foglio Google (3 minuti, dal computer)

1. Crea un foglio nuovo su https://sheets.new e chiamalo "Magazzino".
2. Menu **Estensioni > Apps Script**. Cancella quello che c'è, incolla tutto `google/Codice.gs` e salva.
3. Ricarica la pagina del foglio. Compare il menu **Magazzino**: scegli **Prepara i fogli e mostra la chiave**. Google chiede il permesso: è lo script che hai appena incollato. Se dice "app non verificata", vai su Avanzate e continua.
4. Se non lo fa da solo, ripeti il punto 3. Copia la chiave.
5. In Apps Script: **Esegui il deployment > Nuovo deployment**, tipo **App web**, Esegui come **Me**, Chi può accedere **Chiunque**. Copia l'indirizzo che finisce con `/exec`.

"Chiunque" serve perché il sito possa scrivere. Senza la chiave le richieste vengono rifiutate.

Se un giorno cambi lo script: **Gestisci deployment > Modifica > Nuova versione**. L'indirizzo resta uguale.

## 2. Il sito su GitHub

1. Crea un repository nuovo **Public**, per esempio `magazzino`.
2. **Add file > Upload files**: trascina tutto il contenuto della cartella (non la cartella stessa), poi **Commit changes**.
3. **Settings > Pages**: Source **Deploy from a branch**, branch `main`, cartella `/ (root)`, **Save**.
4. Dopo qualche minuto il sito è su `https://TUONOME.github.io/magazzino/`.

Nel repository non ci sono né dati né chiave: la chiave resta sul telefono.

## 3. Collegare il telefono

Apri il sito, vai in **Impostazioni**, incolla indirizzo e chiave, premi **Salva e collega**.

## Da sapere

- **Prodotti**: si può modificare a mano. **Giacenze** viene riscritto a ogni movimento, quindi non modificarlo. **Movimenti** è lo storico.
- Senza rete le letture restano sul telefono e partono quando torna.
- Lotto e scadenza letti dalla scritta stampata vanno sempre controllati.
- Non sostituisce i registri obbligatori per legge (per esempio stupefacenti).
- Non scrivere dati di pazienti nelle note.

Librerie incluse: barcode-detector e zxing-wasm (MIT), Tesseract.js (Apache 2.0), carattere Archivo (OFL).
