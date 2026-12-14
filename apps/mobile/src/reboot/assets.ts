import type { ImageSourcePropType } from 'react-native';

export const REBOOT_ASSETS: Record<
  | 'heroWonderland'
  | 'mascotBibo'
  | 'mascotBiboParty'
  | 'portalMemory'
  | 'portalLogic'
  | 'portalSpeed',
  ImageSourcePropType
> = {
  heroWonderland: require('../../assets/reboot/hero_wonderland.jpg'),
  mascotBibo: require('../../assets/reboot/mascot_bibo.jpg'),
  mascotBiboParty: require('../../assets/reboot/mascot_bibo_party.jpg'),
  portalMemory: require('../../assets/reboot/portal_memory.jpg'),
  portalLogic: require('../../assets/reboot/portal_logic.jpg'),
  portalSpeed: require('../../assets/reboot/portal_speed.jpg'),
};
