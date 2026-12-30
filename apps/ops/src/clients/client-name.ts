// The client whose page is open, by name, for a question that names them (./RefundPayment.tsx); null anywhere else.

import { createContext } from "react";

export const ClientName = createContext<string | null>(null);
