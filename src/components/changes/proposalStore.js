// proposal store (module-level singleton so chat & changes tab share it)

let proposals = [];
const listeners = new Set();
function emit() { for (const l of listeners) l(proposals.slice()); }

export const ProposalStore = {
  list: () => proposals.slice(),
  add(p) { proposals = [...proposals, { id: "p_" + Math.random().toString(36).slice(2, 8), ...p }]; emit(); },
  remove(id) { proposals = proposals.filter(p => p.id !== id); emit(); },
  clear() { proposals = []; emit(); },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
