// Hands /avisos/* over to the reminders Worker (avisos/worker.js)
export const onRequest = ({ request, env }) => env.AVISOS.fetch(request);
