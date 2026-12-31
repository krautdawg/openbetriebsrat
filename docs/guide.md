# User guide

For works councils in Germany (Betriebsrat), their substitutes and their office. [Deutsche Fassung](anleitung.md)

Try everything in the [demo](https://openbetriebsrat.saas-killer.com/app/anmelden) first. The sign-in page offers three accounts: chair, member and substitute. Everything there is invented, so please enter nothing real. Words in **bold type** appear exactly like that in the app. How to bring OpenBetriebsrat to a server is described in [installation.md](installation.md), what happens to the data in [datenschutz.md](datenschutz.md) (both in German).

Two sentences always hold: the app calculates with what you enter. And it gives no legal advice.

**Who reads what?**

- You are chair or deputy: everything, section 1 first
- You are a member: sections 2 to 5
- You are a substitute, or a representative of disabled employees (SBV) or trainees (JAV): section 7 only
- You work in the office of the council: sections 4 and 7

## 1. Set up (chair or deputy)

1. On the first start the app asks for your office, the establishment, the state, the election, the term and who runs the server. At the end choose **Finish the set-up**. The state decides the public holidays.
2. **Settings → Name and address:** these details appear on your letters.
3. **Council → Add a person:** members and substitutes, with list and place or with votes. Without these the app cannot suggest a substitute. If you have an Excel list, read it in (see below).
4. At the person, **Set up an account**, then **Create invitation**. Start with the deputy, so that somebody can go on when you are ill. Use e-mail addresses the employer cannot read.
5. **Settings → Security:** set up a second factor, most easily a passkey. Under **Settings → Works council** the chair can **Make it required** for personnel cases. Keep the recovery codes away from your phone.

**Reading in a list.** The link **Have you kept this in an Excel list so far?** is at the bottom of the pages **Requests**, **Resolutions** and **Council**. The app reads XLSX and CSV. It recognises common German column names; you assign the rest in the preview.

| List | What it should hold |
|---|---|
| **Members and substitutes** | Name (required), Vorname (first name), Status, Liste (list), Platz (place) or Stimmen (votes), Geschlecht (gender), E-Mail |
| **Requests and deadlines** | Eingang (receipt), Vorgang (kind), Name, Abteilung (department), Frist (last day), Antwort am (answered on) |
| **Resolutions** | Wortlaut (wording, required), Nummer (number), Sitzung (meeting), Thema (topic), Ja, Nein, Enthaltung (yes, no, abstained) |

1. Choose what the list holds, then the file, then **Check list**.
2. See which columns are taken over. The app does not store the others.
3. Answer the open questions and choose **Take over the list**. Nothing changes before that.
4. Compare a few rows with your old list. The app calculates every period anew. If something is wrong: **Undo the import**.

We have tested this with invented files only, not with an export from another program.

## 2. A request arrives

On the same day choose **Requests → Enter a request**: what the employer wants, when it arrived, who received it, whether the papers are complete. If you do not know something, leave it empty. The app asks for it. Until then it says **Last day unclear** and names an earlier day as a precaution.

Add the employer's letter with **File it**.

**The big word** shows what applies if you say nothing: **Yes** for section 99 and for a dismissal with notice, **Nothing** for a dismissal without notice. It fills up as time passes. **How the day is calculated** shows each step with weekends and public holidays.

Requests stand in four groups:

| Group | Meaning |
|---|---|
| **Clear up** | A detail or the proof is missing, or the period has ended |
| **Today** | You should act today |
| **Running** | In the order of the day by which you should act |
| **Answered** | The answer has arrived |

Every request has exactly one next step as a button.

- **Papers missing?** Use **Ask for the papers** before the period ends. The chair can ask at once; have the next meeting confirm it. The period keeps running, and it does not replace your answer.
- **The employer does not want to wait?** Enter the provisional measure in the details. Then **Dispute the urgency** comes first. Whether you want that is your decision; if so, do it at once.
- **Has the period been extended?** Enter it in the details with the day it was agreed and its proof. It counts only if it was agreed before the period ended.
- **Reminders** go by e-mail to the chair, the deputy and the member in charge. They hold number, section and day, no names. Do not rely on them alone: an e-mail can fail to arrive.

## 3. Meeting

1. **Put on an agenda** adds the request to a meeting. Only its number appears there. If the next date is too late, choose **New extraordinary meeting**. Other meetings start under **Meetings → Plan a meeting**.
2. **Add an item:** title, goal, proposed resolution and papers. Put no names in titles, they appear in the e-mail.
3. **Who comes:** if somebody is missing, **Invite a stand-in** suggests the next person and says why. If the app cannot be sure, you decide and write down the reason.
4. **Send the invitation:** the list above it shows what is still missing. Whoever gets no e-mail receives it on paper: **Invitation as PDF**. If an item is added later, use **Send the supplement**.
5. On the day of the meeting: **Open the meeting**, enter who is there, **Save attendance**.
6. For each item choose **Vote**: wording and votes, then **Record the resolution**. You vote in the room, the app checks the count. It says whether there is a quorum and which majority is needed. An abstention works like a no.

**Minutes:** Add what is still missing, then **Print the minutes (PDF)**. Two people sign on paper: whoever led the meeting and one more member. Enter the day and where the paper is kept, and choose **Note the signatures and close**. From then on the text is locked. Objections are added with **Attach an objection or addendum**.

## 4. Answer

1. **Write the answer** needs an adopted resolution on this request. You choose the grounds from the statute and write the reasons yourselves. Repeating the statute is not enough.
2. **Create the letter**, then **Open the letter (PDF)**. Print it, sign it, hand it over. Have the receipt signed on a copy. The app does not send the letter.
3. **Enter the receipt:** day, time, who accepted it and what shows this. Only now does the request count as answered.
4. **Close the case.** After that nobody changes anything. The chair can **Reopen** it with a reason. While the period runs, **No statement by choice** needs a resolution.

If the letter contains a mistake, choose **Change the letter**. If it has gone out but is not valid: **Declare void**. The period then counts as open again.

## 5. Find and suspend resolutions

**Resolutions** searches by topic, number and year. If one of the representations asks for a resolution to be suspended, choose **Enter a suspension** at the resolution. It then rests for a week. The period towards the employer keeps running; both days are shown. If it ends before the week is over, vote again before that. Otherwise an earlier vote needs the consent of the representation. If the answer has already arrived at the employer, a suspension no longer changes anything.

## 6. The council changes

- **Somebody is on leave:** **Council → Enter an absence**. Every member enters their own.
- **Somebody leaves:** at the person, **End the mandate**, then **Let them move up**. Rights and offices still hold on the last day and then end by themselves.
- **A new chair or deputy:** **Give an office**.
- **New election:** **Council → Term of office**, there **Prepare the next term**. The old one goes on until you choose **Start the term**. You hold the election itself outside the app.

## 7. For substitutes, SBV, JAV and office staff

You get an e-mail with a link and set a password.

- **Substitute:** you see a meeting when you are invited to it, until the end of that day.
- **SBV, JAV and other guests:** you see the meetings you are invited to, no personnel cases.
- **Office staff:** you see dates and meetings. Personnel cases open only if the council has resolved on it and the day is entered.
- **Are you coming?** Choose **Answer** in the meeting, so that a stand-in can be invited in time. If it is urgent, call.

## 8. Take, show and erase data

- **Erasing:** **Settings → Erasure** shows closed personnel cases that are due. Choose **Erase the case** or **Keep the case** and say why. The app erases no case by itself.
- **Data protection:** on the same page, **Open the data protection concept (PDF)** and **Show the text for the register**. Both come from your settings. Read them and resolve on them.
- **Take everything with you:** **Settings → Full export → Create full export** gives you all data and files as a ZIP. It is ready for seven days. It holds personnel cases, so keep it locked away.
- **Who has seen what?** At the bottom of the case, **Who has opened the case**. Changes are listed under **Settings → Audit log**.
- **AI assistant:** It is off until the chair enters the day of your resolution under **Settings → Works council** and chooses **Switch agents on**. It calculates periods and drafts meetings and tasks. It does not see requests, names, resolutions or minutes. More in [agents.md](agents.md#english).

## 9. When the app refuses something

| Message | What it means | What you do |
|---|---|---|
| "This answer lacks a resolution." | Without a resolution there is no answer to the employer. | **Put on an agenda**, then vote. |
| "No answer has arrived yet." | The letter is written, but its receipt is not entered. | **Enter the receipt**, or choose another outcome when closing. |
| "This case is already on the agenda." | It is in a coming meeting already. | Open the meeting. |
| "This meeting is not until {day}." | You can open a meeting only on its day. | Wait, or plan an extraordinary meeting. |
| "The invitation has already been sent." | Everybody has the old version. | Add an item and **Send the supplement**, or cancel the meeting. |
| "This item was not in the invitation in good time." | Everybody present must first agree to deal with it. | Ask everybody and enter how many are in favour. |
| "Fewer than half took part. No resolution comes about this way." | There is no quorum. | Invite stand-ins, hold a new meeting. |
| "There are more votes than people present for this item." | Attendance and votes do not match. | Check both. |
| "These minutes have not been printed yet." | They are signed on paper. | First **Print the minutes (PDF)**. |
| "The minutes have changed since the last print." | The paper shows an old version. | Print again, sign again. |
| "The minutes are signed." | The text is locked. | **Attach an objection or addendum**. |
| "Your rules of procedure hold no rule on video meetings." | Without it the app plans no video. | Adopt one, then enter it under **Settings → Works council**. |
| "All seats are taken on one of these days." | You do not have that many members. | First **End the mandate** of somebody. |
| "Then there would be a day on which nobody with an account is chair or deputy." | Otherwise nobody could manage the app. | Fill the other office first. |
| "You have no mandate in the works council today." | Your mandate is over or has not begun. | Ask the chair. |
| "You see only the meetings you are invited to." | The page belongs to another meeting. | Ask the chair. |
| "Someone has changed this in the meantime." | Two people worked at the same time. | Reload the page and enter it again. |
| "The table is too large." | More than 2,000 rows, 200 columns or 10 MB unpacked. | Split it into several files. |
| "This table cannot be opened." | It has a password, for example, or the old XLS format. | Save it without a password as XLSX. |
| "The invitation link is invalid or has expired." | It works once and for seven days. | The chair invites you again. |
| "This is locked in the demo." | Accounts, offices and uploads are off there. | You need an installation of your own. |

After five wrong passwords the sign-in is locked, first for a minute, then twice as long each time, at most an hour. **Forgotten your password?** sends you a link that works for 60 minutes. A file may have at most 20 MB.

## 10. The words of the app

| Word | Meaning | German in the app | Name in API and MCP |
|---|---|---|---|
| Request, case | What the employer submits to the council | Anfrage, Vorgang | |
| Receipt of the answer | The day your letter arrives at the employer | Zugang | |
| Period | The time you have to answer | Frist | `deadline-calculation` |
| **Meeting on {day}** | The council meets with an agenda | Sitzung | `meetings` |
| **Agenda** | What you discuss and resolve on | Tagesordnung | `items` |
| **Resolution** | What you decided with a majority | Beschluss | |
| **Minutes** | The record with two signatures | Niederschrift | |
| **Substitute** | Stands in for a member who cannot come, or moves up | Ersatzmitglied | |
| **Enter a suspension** | A resolution rests for a week | Aussetzung | |
| **Tasks** | What somebody does by when | Aufgaben | `tasks` |

Where the last column is empty, an assistant has no access.

## 11. What OpenBetriebsrat does not do

- It does not check whether your grounds hold or a resolution is valid. Ask your trade union or an expert.
- It sends no letters to the employer and replaces no signature.
- It holds no online votes and records no meeting.
- Works council elections, time recording, committees, central and group works councils and councils with one person are missing.
- Staff councils of public authorities (Personalrat) and staff representations of churches (MAV) fall under other law. For them the app calculates wrongly.
- It hides nothing from the person who runs the server. Read [the three ways](installation.md) first (German).
- Printed papers are in German.

## Something is missing or unclear?

Open an [issue](https://github.com/krautdawg/openbetriebsrat/issues/new/choose), without real names and without cases from your establishment, not even in pictures.
