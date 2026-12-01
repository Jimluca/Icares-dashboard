// Gegevens uit WeFact zoals het scherm ze nodig heeft.

export interface Debiteur {
  id: number
  code: string
  /** Bedrijfsnaam, of de naam van de persoon als er geen bedrijfsnaam is */
  naam: string
  contactpersoon: string
  email: string
  adres: string
  postcode: string
  plaats: string
  telefoon: string
}
