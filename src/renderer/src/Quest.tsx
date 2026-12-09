// Quest: de importtool die opdrachten in Quest zet, komt hier in het dashboard.
// Zolang de tool er nog niet in zit, legt deze pagina uit wat er nodig is.
export function Quest() {
  return (
    <div className="page">
      <header className="pane-head">
        <h1>Quest – importtool</h1>
      </header>
      <div className="card stack quest-placeholder">
        <p className="lead">De Quest-importtool komt hier.</p>
        <p>
          Met de importtool zet je een opdracht (een Word-bestand in het importformat) in Quest. Die tool wordt hier ingebouwd, zodat je hem vanuit het dashboard
          gebruikt, en daarna uitgebreid met een controle van het format vóór het importeren.
        </p>
        <p className="muted small">
          Daarvoor is de tool zelf nodig: de map of de code, en hoe hij opdrachten in Quest zet (via een website, een API of de database).
        </p>
      </div>
    </div>
  )
}
