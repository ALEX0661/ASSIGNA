import ActivityLogPanel from '../../components/common/ActivityLogPanel'
import { useTour } from '../../hooks/useTour.jsx'

const COORD_ACTIVITY_STEPS = [
  {
    target: '#tour-activity-categories',
    title: 'Filter by Category',
    content: 'Narrow the feed to Courses, Faculty & Specs, Rooms, Policy & Hours, Roles, Schedules, or Department updates.',
    disableBeacon: true,
    placement: 'bottom',
  },
  {
    target: '#tour-activity-search',
    title: 'Search Changes',
    content: 'Filter by person, role, course code, room, or changed field.',
    placement: 'bottom',
  },
  {
    target: '#tour-activity-actions',
    title: 'Info, Export & Refresh',
    content: 'Check visibility rules via the info badge, export to CSV, or refresh for new events.',
    placement: 'bottom',
  },
  {
    target: '#tour-activity-feed',
    title: 'Change Timeline',
    content: 'Chronological feed grouped by date showing who changed what and when.',
    placement: 'top',
  },
]

export default function CoordActivityLogPage() {
  const { TourElement } = useTour('coordActivityLog', COORD_ACTIVITY_STEPS)

  return (
    <>
      {TourElement}
      <ActivityLogPanel
        mode="page"
        role="coordinator"
        infoTitle="Program Activity Log"
        infoItems={[
          { key: 'scope', label: 'Visibility', text: 'Shows changes for your program plus shared department rooms, faculty, policies, and schedules.' },
          { key: 'privacy', label: 'Privacy', text: 'Sensitive credential and password resets are hidden from Program Chairs.' },
          { key: 'export', label: 'Export', text: 'Use Export CSV to download the currently filtered timeline.' },
        ]}
      />
    </>
  )
}
