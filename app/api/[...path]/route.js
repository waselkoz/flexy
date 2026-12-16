import api from '../../../lib/api';

export const dynamic = 'force-dynamic';
// Une recharge se traite après la réponse (relances comprises) : jusqu'à ~45 s dans le pire cas.
export const maxDuration = 60;
export const GET = req => api.handle(req);
export const POST = req => api.handle(req);
export const PATCH = req => api.handle(req);
