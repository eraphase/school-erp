import React from 'react';

const AuroraBackground = () => (
  <div
    className="pointer-events-none fixed inset-0 -z-10"
    style={{ backgroundColor: 'var(--mg-page-bg, #f9f9fa)' }}
    aria-hidden="true"
  />
);

export default AuroraBackground;
