SafeScan - HTML/CSS version (no Python, no server)

OPEN IT
  Double-click index.html. It works offline (the page fonts load from Google Fonts when online).

DEPLOY IT (free, no build step)
  - Netlify: drag this whole folder onto app.netlify.com/drop
  - GitHub Pages: upload the folder to a repo, Settings > Pages > deploy from branch
  - Any web host: upload the files as they are

FILES
  index.html       page structure
  style.css        design (light + dark mode follow the visitor's system setting)
  app.js           charts, tables, sliders, and the Random Forest runner
  data/data.js     the exported Random Forest (200 trees) + model comparison + data previews

NOTE
  A browser cannot open a .joblib file, so the Random Forest was exported to data/data.js and is run
  by app.js. Its probabilities were checked against the original scikit-learn model on 304 accounts
  (identical). If you retrain the model, the export has to be regenerated.
