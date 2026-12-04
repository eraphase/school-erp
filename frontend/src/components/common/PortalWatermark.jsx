import React from 'react';
import watermark from '../../assets/era_phase_transparent_seamless.gif';

const PortalWatermark = () => (
  <div className="portal-watermark" aria-hidden="true">
    <img src={watermark} alt="" draggable="false" />
  </div>
);

export default PortalWatermark;
