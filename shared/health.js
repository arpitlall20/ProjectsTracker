/**
 * The health a project should have in `stage`, given the health it has now (if any).
 * Ideas have no work to judge yet, and work that is under way is no longer "not started".
 * A reported risk is always kept.
 */
export function healthForStage(stage, health = 'on_track') {
  if (stage === 'idea' && health === 'on_track') return 'not_started';
  if ((stage === 'current' || stage === 'live') && health === 'not_started') return 'on_track';
  return health;
}
