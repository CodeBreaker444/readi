/** A system of a client, as shown on the flight request map and listed to the client's DCC. */
export interface ClientSystem {
  id: number;
  code: string | null;
  name: string;
  /** Null when the system has no usable coordinates. */
  lat: number | null;
  lng: number | null;
  hasZones: boolean;
}

/** A system that can be marked on the map. */
export type ClientSystemSite = ClientSystem & { lat: number; lng: number };
