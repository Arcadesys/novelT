// Proposal card (rendered inside chat messages).

import React, { useMemo } from 'react';
import * as WPGit from '../../lib/git.js';

export default function ProposalCard(props) {
  const { proposal, onAccept, onReject, onViewDiff } = props;
  const ops = useMemo(() => WPGit.diffLines(proposal.before, proposal.after), [proposal]);
  const stat = useMemo(() => WPGit.summarizeDiff(ops), [ops]);
  return (
    <div className="wp-prop">
      <div className="wp-prop-head">
        <span className="wp-prop-glyph" aria-hidden>✎</span>
        <div className="wp-prop-meta">
          <div className="wp-prop-title">Edit · {proposal.sheetTitle}</div>
          <div className="wp-prop-stats">
            <span className="wp-prop-add">+{stat.added}</span>
            <span className="wp-prop-del">−{stat.removed}</span>
          </div>
        </div>
      </div>
      {proposal.message && <div className="wp-prop-msg">{proposal.message}</div>}
      <div className="wp-prop-actions">
        <button className="wp-btn wp-btn--primary" onClick={() => onAccept(proposal)}>Accept</button>
        <button className="wp-btn" onClick={() => onViewDiff(proposal)}>View diff</button>
        <button className="wp-link-btn" onClick={() => onReject(proposal)}>Reject</button>
      </div>
    </div>
  );
}
