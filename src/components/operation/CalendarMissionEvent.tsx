import type { OperationCalenderStatus, OperationItem } from '@/config/types/operation'
import type { EventContentArg } from '@fullcalendar/core'
import { AlertTriangle, Plane, User } from 'lucide-react'

export const STATUS_CLASS: Record<OperationCalenderStatus, string> = {
  Scheduled: 'ops-ev-scheduled',
  'In Progress': 'ops-ev-progress',
  Completed: 'ops-ev-completed',
  Cancelled: 'ops-ev-cancelled',
}

interface Props {
  arg: EventContentArg
  notOperationalLabel: string
}

export function CalendarMissionEvent({ arg, notOperationalLabel }: Props) {
  const operation = arg.event.extendedProps.operation as OperationItem
  const isNonOp = Boolean(arg.event.extendedProps.isNonOp)
  const name = operation.mission_name || operation.mission_code || arg.event.title
  const { pilot_name: pilot, vehicle_code: vehicle, location } = operation

  const tooltip = [
    name,
    arg.timeText,
    pilot,
    vehicle,
    location,
    isNonOp ? notOperationalLabel : null,
  ].filter(Boolean).join('\n')

  const warning = isNonOp && <AlertTriangle size={11} className="ops-card-warning" aria-label={notOperationalLabel} />

  if (arg.view.type === 'dayGridMonth') {
    return (
      <div className="ops-card ops-card-row" title={tooltip}>
        {warning}
        <span className="ops-card-time">{arg.timeText}</span>
        <span className="ops-card-name">{name}</span>
      </div>
    )
  }

  const meta = (
    <>
      {pilot && <span className="ops-card-meta"><User size={10} />{pilot}</span>}
      {vehicle && <span className="ops-card-meta"><Plane size={10} />{vehicle}</span>}
    </>
  )

  if (arg.view.type === 'listWeek') {
    return (
      <div className="ops-card ops-card-list" title={tooltip}>
        {warning}
        <span className="ops-card-name">{name}</span>
        {meta}
      </div>
    )
  }

  // Week view. The name comes first so it stays readable on the shortest cards.
  return (
    <div className="ops-card" title={tooltip}>
      <span className="ops-card-row">
        {warning}
        <span className="ops-card-name">{name}</span>
      </span>
      <span className="ops-card-time">{arg.timeText}</span>
      {meta}
    </div>
  )
}
