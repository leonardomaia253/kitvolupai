import { monitorAvailability } from '../availability-monitor.mjs';

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(monitorAvailability(env,new Date(controller.scheduledTime))
      .catch(() => console.error('Availability monitor requires review.')));
  },
  fetch() { return new Response('Not found',{status:404}); },
};
