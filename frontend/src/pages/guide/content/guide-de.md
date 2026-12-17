## {#welcome} Willkommen bei Voxis

Voxis macht aus Audio durchsuchbare Transkripte und KI-Zusammenfassungen. Sie können Ihre Ergebnisse auch exportieren und andere Werkzeuge über die API oder MCP anbinden.

Voxis steht unter der AGPL-3.0-only. Über **Quellcode herunterladen** auf der Startseite erhalten Sie den Quellcode dieser Installation. Die Lizenz finden Sie unter **Bedingungen und Lizenz**.

Ihre Organisation betreibt Voxis auf einem eigenen Server. Für ein Transkript sendet der Server Ihr Audio an Speechmatics, einen Cloud-Transkriptionsdienst, und nutzt dabei das Speechmatics-Konto Ihrer Organisation. Das Audio wird unter einem neutralen Dateinamen gesendet, nicht unter Ihrem ursprünglichen Dateinamen. Danach bittet Voxis Speechmatics, den Auftrag zu löschen.

Ihr Administrator kann stattdessen einen anderen Transkriptionsdienst wählen. Mit dem lokalen Speechmatics-Container bleibt Ihr Audio auf den eigenen Servern Ihrer Organisation. Mit Microsoft MAI-Transcribe geht Ihr Audio an den Dienst von Microsoft. Fragen Sie Ihren Administrator, welcher Dienst in dieser Installation genutzt wird.

Zusammenfassungen schreibt ein Gemma-KI-Modell, das Ihre Organisation selbst betreibt. Ihr Transkript geht nur an dieses Modell.

Voxis verschlüsselt gespeicherte Audiodateien, Transkripte und Zusammenfassungen. Dateiangaben wie Namen und Titel sowie Kontodaten werden ohne diese Verschlüsselung gespeichert. Wer den Server betreibt, kann auf Ihre Daten zugreifen. Nutzen Sie Voxis daher nur, wenn Sie diesen Personen vertrauen.

## {#sign-in} Anmeldung und Kontosicherheit

Ihre Installation verwendet den gebündelten Keycloak-Realm `voxis-oss` und den Client `voxis-oss-web`. Die Anmeldung nutzt PKCE mit S256 und benötigt daher HTTPS oder localhost.

- Bitten Sie Ihren Administrator, Ihr Konto anzulegen und ihm Zugriff auf Voxis zu geben.
- Wenn Sie sich anmelden können, aber eine Meldung sehen, dass Sie sich an Ihren Administrator wenden sollen, hat Ihr Konto noch keinen Zugriff. Ihr Administrator kann das in Keycloak ändern.
- Ändern Sie Passwort und Mehrfaktor-Authentifizierung in der Keycloak-Kontokonsole.
- Voxis bietet keine Selbstregistrierung, kein Social Login, keine E-Mail-Verifizierung und keine Kontolöschung. Wenden Sie sich an Ihren Administrator.

## {#upload} Audio hochladen

Wählen Sie **Hochladen** auf der Seite **Start**, oder klicken Sie im linken Menü auf **Neues Transkript**. Ziehen Sie eine Audiodatei in das Fenster, oder wählen Sie sie auf Ihrem Computer aus. Voxis akzeptiert gängige Audioformate: .mp3, .wav, .m4a, .ogg, .flac, .webm, .aac und .opus.

Während des Hochladens zeigt die Zeile der Datei eine kleine Schrittanzeige und nennt den aktuellen Schritt: **Wird hochgeladen**, **Wird verschlüsselt**, **Sicherheitsprüfung**, dann **Bereit**. Nutzt Ihre Organisation keine Sicherheitsprüfung, entfällt dieser Schritt.

Sobald die Datei bereit ist, öffnen Sie ihre Seite und klicken auf **Transkribieren**.

1. Wählen Sie die Sprachen, die Sie in der Aufnahme erwarten, oder lassen Sie die Einstellung auf automatisch. Automatisch ist eine sichere Wahl – das Transkript folgt in jedem Fall dem, was im Audio tatsächlich gesprochen wird.
2. Mit **Sprechertrennung** legen Sie fest, ob Voxis jeden Sprecher kennzeichnet.
3. Wenn Sie wissen, wie viele Personen in der Aufnahme sprechen, stellen Sie **Anzahl der Sprecher** ein. Am meisten hilft das, wenn nur eine oder zwei Personen sprechen. Lassen Sie die Einstellung auf **Automatisch erkennen**, wenn Sie unsicher sind. Eine falsche Zahl verschlechtert die Sprechertrennung.
4. Falls angeboten, aktivieren Sie **Audio verbessern**, um Hintergrundgeräusche vor der Transkription zu verringern.

Sobald ein fertiges Transkript vorliegt, zeigt die Seite Start **Letzte Sitzung**: die neueste abgeschlossene Sitzung in Ihrer Organisation mit Titel, Länge, Anzahl der Sprecher und den fertigen Zusammenfassungen. Mit **Öffnen** öffnen Sie sie.

In der Mediathek können Sie Dateidetails ändern, den Leser öffnen, Audio und Transkripte durchsuchen und eigene Medien löschen. Bei der Suche im Transkriptinhalt prüft Voxis abgeschlossene Transkripte seitenweise in begrenzten Schritten. Verwenden Sie **Weitere Transkripttreffer laden**, wenn die Schaltfläche erscheint, um mit älteren abgeschlossenen Transkripten fortzufahren.

Um von überall aus zu suchen, drücken Sie Strg+K (⌘K auf dem Mac). Zuerst erscheinen passende Titel und Dateien, danach Treffer aus den neuesten Transkripten. Findet Voxis nichts, wählen Sie **Stattdessen in der Mediathek suchen**, um auch ältere Transkripte zu durchsuchen.

Das Löschen einer Datei ist endgültig. Audio, Transkripte, Zusammenfassungen sowie Name, Titel und Beschreibung der Datei werden vom Server entfernt. Das lässt sich nicht rückgängig machen. Kopien in bereits vorhandenen Sicherungen Ihrer Organisation bleiben erhalten, bis diese Sicherungen gelöscht werden.

Benutzerdefinierte Wörterbücher und Vokabelpakete sind in Voxis nicht verfügbar.

[[screenshot:dashboard-capture|Die Voxis-Startseite mit den Optionen zum Aufnehmen und Hochladen]]

[[screenshot:library-search|Voxis-Mediathek-Suche mit Treffern im Transkriptinhalt und Fortsetzen-Steuerung]]

## {#record} Aufnehmen und wiederherstellen

Um ein Live-Gespräch aufzunehmen, klicken Sie auf der Seite **Start** auf **Aufnehmen**. Das führt zur Aufnahmeseite. Sie füllt den ganzen Bildschirm, damit Sie während der Aufnahme nichts unterbricht. **Abbrechen** oben rechts führt zurück zur vorherigen Seite.

1. Wählen Sie unter **Aufnahmequelle**, was aufgenommen wird: **Mikrofon** für nur Ihr Mikrofon, oder **Meeting-Audio** für Ihr Mikrofon plus den Ton eines Online-Meetings. **Meeting-Audio** funktioniert nur in Chrome oder Edge auf einem Computer. In Firefox, Safari und auf Smartphones ist die Option ausgegraut, und Voxis nimmt nur Ihr Mikrofon auf.
2. Prüfen Sie unter **Mikrofon** das angezeigte Gerät. Wenn Sie mehrere haben, wählen Sie das richtige aus der Liste.
3. Um zu prüfen, ob Voxis Sie hört, klicken Sie auf **Mikrofon testen** und sprechen Sie. Sie sehen dann **Wir hören Sie** oder **Noch kein Ton. Prüfen Sie das Mikrofon.** Dieser Schritt ist freiwillig, und beim Test wird nichts aufgenommen.
4. Klicken Sie auf **Aufnahme starten**.
5. Wenn Sie Meeting-Audio gewählt haben, bittet Voxis Sie zuerst zu bestätigen, dass die Zustimmung vorliegt. Danach fragt Ihr Browser, was geteilt werden soll. Stellen Sie sicher, dass alle im Meeting wissen, dass es aufgezeichnet wird.

Um ein Online-Meeting aufzunehmen, verwenden Sie Chrome oder Edge auf einem Computer. In Firefox, Safari und auf Smartphones kann Voxis nur Ihr Mikrofon aufnehmen.

- Läuft das Meeting im Browser (Teams, Zoom oder Google Meet im Web), geben Sie den Tab des Meetings frei und lassen Sie die Option zum Teilen des Tab-Audios eingeschaltet.
- Nutzen Sie die Zoom- oder Teams-App, geben Sie den gesamten Bildschirm frei und schalten Sie die Option zum Teilen des Systemaudios ein. Sie bleibt aus, bis Sie sie einschalten. Auf einem Mac setzt das macOS 14.2 oder neuer voraus, und der Mac fragt einmal nach der Erlaubnis, Systemaudio aufzunehmen.
- Lassen Sie das Meeting über den Standardlautsprecher oder das Standard-Headset Ihres Computers laufen. Ton, den die Meeting-App an ein anderes Gerät schickt, hört Voxis nicht.
- Tragen Sie nach Möglichkeit Kopfhörer. Bei Lautsprechern nimmt Ihr Mikrofon die anderen Teilnehmenden ein zweites Mal auf.
- Hört Voxis eine Minute lang nichts aus dem Meeting, warnt es Sie auf der Aufnahmeseite und im Titel des Browser-Tabs. Fällt Ihr Mikrofon aus, etwa weil sich ein Bluetooth-Headset trennt, wechselt Voxis zu einem anderen Mikrofon und nimmt weiter auf.
- Beenden Sie die Freigabe im Browser, endet die Aufnahme und wird gespeichert. Bricht die Internetverbindung ab, nimmt Voxis weiter auf und sendet das Audio, sobald die Verbindung zurück ist.

Sie können jederzeit auf **Pausieren** klicken und die Aufnahme später mit **Fortsetzen** weiterführen. Klicken Sie auf **Stoppen**, die Hauptschaltfläche, wenn Sie fertig sind. Die Schaltfläche wird wenige Sekunden nach Beginn der Aufnahme verfügbar.

Wenn Ihr Computer während der Aufnahme abstürzt oder sich der Browser-Tab schließt, bleibt bereits gespeichertes Audio erhalten. Wenn Sie die Aufnahmeseite das nächste Mal öffnen, bietet Voxis an, das Gespeicherte wiederherzustellen (**Wiederherstellen**) oder es zu verwerfen (**Verwerfen**).

Bis zum Upload bleiben Teile Ihrer Aufnahme in diesem Browser gespeichert. Sie sind verschlüsselt, aber der Schlüssel liegt im selben Browser. Das schützt also nur vor einem flüchtigen Blick. Beim Abmelden löscht Voxis diese Teile. Wenn noch nicht alle Teile hochgeladen sind, warnt Voxis Sie vorher. Die Teile werden auch gelöscht, wenn sich eine andere Person in diesem Browser anmeldet. Warten Sie an einem gemeinsam genutzten Computer, bis der Upload fertig ist, und melden Sie sich dann ab.

Wenn Ihr Administrator eine Aufbewahrungsfrist für Aufnahmen festgelegt hat, wird das Audio von Browser-Aufnahmen nach Ablauf dieser Frist endgültig gelöscht. Transkript und Zusammenfassungen bleiben erhalten.

Wenn eine Transkription fehlschlägt, zeigt ihre Aktivitätskarte eine sichere Fehlerkategorie. Öffnen Sie den Eintrag, prüfen Sie bei Bedarf die Anbieter-Einstellung und versuchen Sie es erneut.

Das Bild unten ist ein kontrolliertes Beispiel mit synthetischen Daten. Es zeigt die Fehlerkarte, nicht ein Live-Ereignis des Dienstes.

[[screenshot:activity-failure|Kontrollierte Voxis-Aktivitätskarte mit einer sicheren Meldung zu einer fehlgeschlagenen Transkription]]

[[screenshot:record|Die Aufnahmeseite vor dem Start, mit Aufnahmequelle, Mikrofon und Startknopf]]

## {#summaries} Zusammenfassungen lesen und exportieren

Der Leser zeigt das Transkript, die Sprecher und Ihre Zusammenfassungen. Auf einem breiten Bildschirm stehen Ihre Zusammenfassungen neben dem Transkript, unter **Zusammenfassungen**. Auf einem kleineren Bildschirm oder dem Smartphone öffnen Sie den Reiter **Zusammenfassungen**. Es gibt vier, je eine pro Schaltfläche:

- **Überblick** – worum es im Gespräch ging.
- **Kernpunkte** – die wichtigen Fakten.
- **Aufgaben** – wer was erledigen muss.
- **Fragen mit Antworten** – aufgeworfene Fragen und wie sie beantwortet wurden.

Nichts wird erstellt, bevor Sie danach fragen. Das lokale Gemma-Modell schreibt jede Zusammenfassung aus dem öffentlichen Prompt-Satz, den Ihr Administrator konfiguriert hat.

Eine Schaltfläche, deren Zusammenfassung fertig ist, trägt kein Zeichen. Die anderen tragen ein kleines: einen leeren Ring für **Nicht erstellt**, einen drehenden Kreis für **Wird erstellt…** und einen roten Punkt für **Fehlgeschlagen**. Öffnen Sie eine noch leere Zusammenfassung, erscheint eine einzige Schaltfläche – etwa **Überblick erstellen**. Ein Klick, und nur diese eine Zusammenfassung wird geschrieben. Um alle leeren auf einmal zu füllen, klicken Sie oben bei den Zusammenfassungen auf **Alle erstellen**. Um eine vorhandene Zusammenfassung zu ersetzen, öffnen Sie sie und klicken in der Werkzeugzeile unter ihrem Text auf **Neu erstellen**.

Sie können Ihren Zusammenfassungen auch eine fachliche Ausrichtung geben. Unter **Alle erstellen** sitzt **Stil der Zusammenfassung** mit sieben Optionen: **Allgemein**, **Recht**, **Investmentanalyse**, **Journalismus**, **Verhandlung**, **Entscheidungsgremium** und **Ermittlung**. Wie die Zeile darunter sagt, gilt der Stil für die nächste Zusammenfassung, die Sie erstellen – welche Schaltfläche Sie auch klicken, **Überblick erstellen**, **Alle erstellen** oder **Neu erstellen**. Sehen Sie diese Auswahl nicht, ist sie für Ihr Konto nicht freigeschaltet. Ihren üblichen Stil legen Sie außerdem einmalig unter **Einstellungen** im Bereich **Zusammenfassungen und Export** fest. Besonders sorgfältige Zusammenfassungen sind ausgeschaltet, bis Ihr Administrator sie aktiviert.

Export ist als PDF, DOCX und JSON verfügbar. Der PDF-Export unterstützt chinesische, japanische und koreanische Schrift nicht zuverlässig; verwenden Sie dafür DOCX oder JSON. Der BAP-Export bleibt Opt-in und ist aus, bis der Betreiber ihn aktiviert.

Um eine Kopie Ihrer Arbeit zu behalten, laden Sie das Audio herunter und exportieren Sie jedes Transkript und jede Zusammenfassung. Für viele Einträge können Sie auch einen API-Schlüssel oder MCP-Tools verwenden.

[[screenshot:reader|Voxis-Transkriptleser]]

[[screenshot:briefings|Die Spalte Zusammenfassungen mit ihren vier Schaltflächen und einer geöffneten Zusammenfassung]]

## {#admin} Administration, API und MCP

Administratoren können den Betriebsstatus prüfen, die Aufbewahrung von Aufnahmen festlegen und die öffentlichen Gemma-Präsentationsprompts bearbeiten. Modellname, Laufzeit, Revision, Quantisierung und verfügbare Nutzungsdaten erscheinen im Administrationsbereich, wenn der Server sie meldet. Speicherkontingente werden in dieser Edition nicht durchgesetzt.

Um ein anderes Tool anzubinden, erstellen Sie einen API-Schlüssel: Öffnen Sie **Einstellungen**, dann **API-Schlüssel**, dann **API-Schlüssel erstellen**. Benennen Sie den Schlüssel nach dem Tool, deaktivieren Sie die Berechtigungen, die es nicht braucht, und wählen Sie die Gültigkeitsdauer – besser 90 Tage als unbegrenzt. Voxis zeigt Ihnen den Schlüssel einmalig, zusammen mit fertigem Einrichtungstext für mehrere Tools. Tools mit MCP-Unterstützung verbinden sich mit Ihrer Voxis-Adresse plus /mcp, zum Beispiel `https://your-voxis-address/mcp`.

Ein Schlüssel braucht **Zusammenfassungen anzeigen**, um Zusammenfassungen zu sehen. Ohne diese Berechtigung enthält ein Transkript-Export nur das Transkript, und ein BAP-Export wird abgelehnt.

Behandeln Sie diesen Schlüssel wie einen Hausschlüssel. Wer ihn besitzt, kann Ihre Transkripte lesen. Wenn ein Schlüssel verloren geht oder versehentlich geteilt wird, klicken Sie bei ihm auf **Widerrufen** und erstellen Sie einen neuen.

API-Schlüssel und die MCP-Tools folgen denselben Organisations- und Eigentumsregeln wie die Anwendung. Halten Sie Schlüssel aus Browser-Code heraus und teilen Sie sie nur mit Tools, denen Sie vertrauen. Wird der Inhaber eines Schlüssels deaktiviert oder verliert er den Zugriff, funktioniert der Schlüssel nach etwa einer Minute nicht mehr.
