## {#welcome} Welcome to Voxis

Voxis turns audio into searchable transcripts and AI summaries. You can also export your work and connect other tools through the API or MCP.

Voxis is published under AGPL-3.0-only. Choose **Download source code** on the home page to get the source for this installation. Open **Terms and licensing** to read the licence.

Your organisation runs Voxis on its own server. To make a transcript, the server sends your audio to Speechmatics, a cloud transcription service, using your organisation's Speechmatics account. It sends the audio under a generic filename, not your original filename. Voxis then asks Speechmatics to delete its copy of the job.

Your administrator can choose another transcription service instead. With the Speechmatics on-premises container, your audio stays on your organisation's own servers. With Microsoft MAI-Transcribe, your audio goes to Microsoft's service. Ask your administrator which one this installation uses.

Summaries are written by a Gemma AI model that your organisation runs itself. Your transcript is sent only to that model.

Voxis encrypts the audio, transcripts, and summaries it stores. File details such as names and titles, and account details, are stored without that encryption. The people who run the server can reach your data, so use Voxis only if you trust them.

## {#sign-in} Sign in and account security

Your installation uses the bundled Keycloak realm `voxis-oss` and the `voxis-oss-web` client. Sign-in needs HTTPS or localhost, because it uses PKCE with S256.

- Ask your administrator to create your account and give it access to Voxis.
- If you can sign in but see a message asking you to contact your administrator, your account does not have access yet. Your administrator can fix this in Keycloak.
- Change your password and multi-factor authentication in the Keycloak account console.
- There is no self-service sign-up, social login, email verification, or account deletion in Voxis. Ask your administrator.

## {#upload} Upload audio

Choose **Upload** on **Home**, or press **New transcript** in the left menu. Drag an audio file into the window, or browse your computer for it. Voxis accepts common audio formats: .mp3, .wav, .m4a, .ogg, .flac, .webm, .aac, and .opus.

While a file uploads, its row shows a small track of steps and names the current one: **Uploading**, **Encrypting**, **Scanning for malware**, then **Ready**. If your organisation does not use the malware scan, that step is left out.

When the file is ready, open its page and press **Transcribe**.

1. Choose the languages you expect to hear, or leave it on automatic. Automatic is a safe choice — either way, the transcript follows what is actually spoken in the audio.
2. Use **Tell speakers apart** to choose whether Voxis labels each speaker.
3. If you know how many people speak in the recording, set **Number of speakers**. It helps most when only one or two people speak. Leave it on **Auto-detect** if you are not sure. A wrong number makes speaker separation worse, not better.
4. If offered, turn on **Enhance audio** to clean up background noise before transcribing.

Once you have a finished transcript, Home shows **Latest session**: the most recent finished session in your organisation, with its title, length, number of speakers, and the summaries that are ready. Press **Open** to go to it.

In the library you can edit file details, open the reader, search audio and transcripts, and delete media you own. When searching transcript content, Voxis checks completed transcripts in bounded pages. Use **Load more transcript matches** when it appears to continue through older completed transcripts.

To search from anywhere, press Ctrl+K (⌘K on a Mac). It lists matching titles and files first, then words found in your most recent transcripts. If nothing turns up, choose **Search in Library instead** to look through older transcripts too.

Deleting a file is permanent. It removes the audio, its transcripts and summaries, and its name, title, and description from the server. It cannot be undone. Copies in your organisation's existing backups remain until those backups are deleted.

Custom dictionaries and vocabulary packs are not available in Voxis.

[[screenshot:dashboard-capture|Voxis Home with the choices to record or upload]]

[[screenshot:library-search|A Voxis library search with transcript-content matches and the continuation control]]

## {#record} Record and recover

To record a live conversation, press **Record** on **Home**. It takes you to the recording page. The page fills your whole screen, so nothing else can interrupt you while you record. **Cancel**, at the top right, takes you back to where you were.

1. Under **Capture source**, choose what to record: **Microphone** for your microphone only, or **Meeting audio** for your microphone plus the sound of an online meeting. **Meeting audio** works only in Chrome or Edge on a computer. In Firefox and Safari, and on phones, it is greyed out and Voxis records your microphone only.
2. Under **Microphone**, check the microphone shown. If you have more than one, pick the right one from the list.
3. To check that Voxis can hear you, press **Test microphone** and speak. You will see **We can hear you** or **No sound yet. Check the microphone.** This step is optional, and nothing is recorded during the test.
4. Press **Start recording**.
5. If you chose meeting audio, Voxis first asks you to confirm that you have consent. Your browser then asks what to share. Make sure everyone in the meeting knows it is being recorded.

To record an online meeting, use Chrome or Edge on a computer. In Firefox and Safari, and on phones, Voxis can record your microphone only.

- If the meeting runs in your browser (Teams, Zoom or Google Meet on the web), share that meeting's tab, and leave the option to share the tab's audio switched on.
- If you use the Zoom or Teams app, share your entire screen and switch on the option to share system audio. It stays off until you switch it on. On a Mac this needs macOS 14.2 or later, and the Mac asks once for permission to record system audio.
- Let the meeting play through your computer's default speaker or headset. Voxis cannot hear sound that the meeting app sends to another device.
- Wear headphones if you can. With loudspeakers, your microphone picks up the other people a second time.
- If Voxis hears nothing from the meeting for a minute, it warns you on the recording page and in the title of the browser tab. If your microphone drops out, for example when a Bluetooth headset disconnects, Voxis switches to another microphone and keeps recording.
- If you stop sharing in the browser, the recording ends and is saved. If the internet drops, Voxis keeps recording and sends the audio once the connection is back.

You can press **Pause** at any point, then **Resume** when you are ready to continue. Press **Stop**, the main button, when you are done. **Stop** becomes available a couple of seconds after you start.

If your computer crashes or the browser tab closes while you are recording, nothing is lost. The next time you open the recording page, Voxis offers to **Recover** what was saved, or **Discard** it.

Until they are uploaded, pieces of your recording are kept in this browser. They are encrypted, but the key is kept in the same browser, so this only stops casual snooping. When you sign out, Voxis clears them. If some pieces have not been uploaded yet, it warns you first. They are also cleared when someone else signs in on this browser. On a shared computer, let the upload finish and then sign out.

If your administrator has set recording retention, the audio of browser recordings is deleted permanently after that period. The transcript and summaries stay.

If a transcription fails, its activity card shows a safe failure category. Open the item, check the provider setting when appropriate, and retry.

The image below is a controlled example with synthetic data. It illustrates the failure card, not a live service event.

[[screenshot:activity-failure|A controlled Voxis activity card showing a safe transcription failure message]]

[[screenshot:record|The recording page before starting, with the capture source, the microphone and the start button]]

## {#summaries} Read summaries and export

The reader shows the transcript, the speakers, and your summaries. On a wide screen your summaries sit beside the transcript, under **Summaries**. On a smaller screen or a phone, open the **Summaries** tab. There are four, one per button:

- **Summary** — what the conversation was about.
- **Key points** — the important facts.
- **To-dos** — who must do what.
- **Q&A** — questions raised and how they were answered.

Nothing is written until you ask for it. The local Gemma model writes each summary from the public prompt set your administrator has configured.

A button whose summary is ready carries no mark. The others carry a small one: an empty ring for **Not generated**, a spinning circle for **Generating…**, and a red dot for **Failed**. Open one with nothing in it and you get a single button — **Generate Summary**, for example. Press it and only that summary is written. To fill every empty one at once, press **Generate all**, at the top of the summaries. To replace a summary you already have, open it and press **Regenerate**, in the row of tools under its text.

You can also give your summaries a professional angle. Under **Generate all** sits **Summary style**, with seven options: **General**, **Legal**, **Investment analysis**, **Journalism**, **Negotiation**, **Decision committee**, and **Investigation**. As the line under it says, the style applies to the next summary you generate — whichever button you press next, **Generate Summary**, **Generate all** or **Regenerate**. If you do not see this choice, it is not enabled on your account. You can also set your usual style once, under **Settings**, in **Summaries & export**. High-stakes summaries are off unless your administrator turns them on.

Export is available in PDF, DOCX, and JSON. PDF export does not reliably support Chinese, Japanese, or Korean scripts; use DOCX or JSON for those scripts. The BAP export stays opt-in and is off unless the operator enables it.

To keep a copy of your own work, download the audio and export each transcript and summary. You can also use an API key or MCP tools to fetch many items.

[[screenshot:reader|Voxis transcript reader]]

[[screenshot:briefings|The Summaries column with its four buttons and one summary open]]

## {#admin} Administration, API, and MCP

Administrators can check operational status, set recording retention, and edit the public Gemma presentation prompts. The served model name, runtime, revision, quantisation, and available usage data appear in the administration area when the server reports them. Storage quotas are not enforced in this edition.

To connect another tool, create an API key: open **Settings**, then **API keys**, then **Create API key**. Name the key after the tool, untick the permissions it does not need, and choose how long the key should last — 90 days rather than no expiration. Voxis shows you the key once, along with ready-made setup text for several tools. Tools that support MCP connect to your Voxis address followed by /mcp, for example `https://your-voxis-address/mcp`.

A key needs **Summary read** to see summaries. Without it, a transcript export holds the transcript only, and a BAP export is refused.

Treat this key like a house key. Anyone holding it can read your transcripts. If a key is ever lost or shared by mistake, press **Revoke** on it and create a new one.

API keys and the MCP tools follow the same organisation and ownership rules as the app. Keep keys out of browser code and share them only with tools you trust. A key stops working about a minute after its owner is disabled or loses access.
