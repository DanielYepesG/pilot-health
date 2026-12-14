# Pilot Health

**Live demo:** https://danielyepesg.github.io/pilot-health/

A browser-only dashboard that tells a team leader whether a tool rollout is actually being adopted. Everything shown here uses **fictional data**. [Resumen en español](#resumen-en-español)

## The problem

I'm working with a field implementation team in 3 cities and 2 countries that is running a two-week pilot to move from Excel and WhatsApp to Jira. Twice a week, the leader needs to know whether people are adopting it and whether work is flowing better. Answering that means cross-checking Jira exports, message counts, surveys and reported hours by hand, so it doesn't happen consistently.

Pilot Health reads those files and shows the metrics, the alerts and the change since the last check-in.

![Pilot Health summary: three alerts, 75.7% of sessions tabulated within 24 hours against an 84% baseline, and the trend across four exports](docs/captura-resumen.png)

*Fictional data. The interface is in Spanish because its users are a team in Colombia and Chile. The headline metric is the share of field sessions whose data was tabulated within 24 hours.*

## Product decisions

1. **Overdue work counts as a miss.** A session held more than 24 hours ago and still not tabulated counts against the metric; one still within its 24 hours is left out and shown separately. Otherwise, work that never gets logged would make the number look better (survivorship bias). In the demo: 75.7% instead of 77.8%.
2. **Usability alerts go by role, not by average.** In the demo, the overall SUS score (a standard usability survey, 0–100) is 72.8 and passes the threshold of 70, but two roles are at 55 and 60.
3. **Small samples are labeled as such.** Every role score shows its *n*, and a period with fewer than 15 sessions reads "7 of 10", with no percentage. Known limit: when *n* = 1, the score identifies a person, so this view is for the leader only.
4. **A fixed cutoff the leader can edit.** Each export is measured at 9:00 a.m., the time of the check-in, so exports stay comparable. If a file has later activity, the app uses that time instead and says so.

![SUS by role, day 7 against day 14: two roles stay below the threshold of 70 while the overall average passes it](docs/captura-sus.png)

## How I built it with Claude Code

- **Brief and rules first.** I wrote the [product brief](01_Brief_Pilot_Health.md) and the working rules in [CLAUDE.md](CLAUDE.md) before any code.
- **Plan mode.** Claude proposed a 10-step plan and asked 7 questions. My answers became dated decisions in the brief. I also overruled it: Claude suggested leaving overdue sessions out of the metric, and I decided they count as misses.
- **Tests.** Calculations are pure functions, separate from the interface, with 89 tests. From step 6 on, tests came first and I asked to see them fail before the code was written.
- **Small commits.** One working change each, with the reasons in the message.
- **Independent verification.** I cross-checked the key figures against an independent calculation in a separate script, not just the app's own tests: the 24-hour rate in all four exports, the median validation time, the SUS scores, WhatsApp messages, maintenance hours, the comparison between the last two exports, and the 7-of-10 period.

## Try it in 2 minutes

1. Open the live demo and click **Cargar datos de ejemplo** (load sample data).
2. Look at the alerts first, then the comparison with the previous export, then adoption by role (*Adopción por rol*).

Prefer to run it locally? Download the repository, open `index.html` and drag in the CSV files from [`datos_ficticios/`](datos_ficticios/). There is nothing to install.

To run the tests: `node tests/run.js`, or open `tests/index.html`.

## Privacy

Your files are processed in the browser's memory and never sent anywhere. The page only downloads the Chart.js library and, if you ask for them, the sample files; without internet, the app still works with tables. This repository contains only fictional data: every CSV comes from [`gen.py`](datos_ficticios/gen.py) with a fixed seed (42).

## Out of scope for v1, and what's next

- **Left out on purpose:** a direct Jira API connection, user accounts or cloud storage, workload forecasting, and correction time, which Jira's CSV export can't provide today.
- **Next:** use it with the pilot's first real export. The goal is to prepare a check-in in under 5 minutes; that is still to be tested.
- **Then:** two new Jira fields, first tabulation time and correction time, to measure rework properly.

## Resumen en español

App web que ayuda al líder de un equipo de campo a saber si un piloto para pasar de Excel y WhatsApp a Jira se está adoptando. Lee los archivos en el navegador, sin enviarlos a ningún lado, y muestra métricas, alertas y cambios entre seguimientos. Por ahora usa solo datos ficticios; el siguiente paso son los datos reales del piloto.
