
export class TicketAssignError extends Error {
  constructor(message: string, public readonly httpStatus: number) {
    super(message);
    this.name = 'TicketAssignError';
  }
}
