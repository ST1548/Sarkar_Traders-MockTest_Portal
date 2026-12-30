# Sarkar Traders | Dynamic Mock Test Portal (v3)

## What's New in v3
- **Live Student Monitor Fixed**: Uses `BroadcastChannel` + `localStorage` polling (every 1.5s) so students appear in the Admin Dashboard immediately after clicking **Start Test** (on the same browser/device).
- **Manual "End Test Now" Button**: Admin can manually close the test at any time before the timer runs out. Active student tabs are automatically closed/submitted and the Report Card is finalized.
- **Full Student Report Card Table**: Displays `#`, `Student Name`, `Status`, `Attempted`, `Right Answers`, `Wrong Answers`, `Skipped`, and `Score`.
- **Download as Excel (.xlsx) & PDF (.pdf)**: Export the complete Report Card with one click (powered by SheetJS and jsPDF).

## How to Update on GitHub
1. Upload and replace `index.html`, `style.css`, `app.js`, and `README.md` in your GitHub repository (`Sarkar_Traders-MockTest_Portal`).
2. Commit directly to the `main` branch.
3. Wait 1 minute and hard-refresh your live GitHub Pages site (`Ctrl + Shift + R`).
