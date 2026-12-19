import {StyleSheet} from 'react-native';
import {T as UI,themedSheet} from './ui';

// Shared listening chrome: quiet separation on the visual plane, not another
// layer of coloured cards. Stay keyed to the active surface/theme.
export const miniDockEdge=()=>UI.fg(.15);

export const folio = themedSheet(() => ({
  searchField:{
    flexDirection:'row',alignItems:'center',minHeight:46,minWidth:0,
    paddingRight:2,borderRadius:10,
    backgroundColor:UI.fg(.065),borderWidth:1,borderColor:UI.fg(.10)
  },
  searchPlain:{minHeight:44,paddingLeft:0,paddingRight:0,borderWidth:0,backgroundColor:'transparent'},
  searchText:{minHeight:44,paddingLeft:39,paddingRight:2,paddingVertical:4},
  musicRule:{borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:UI.fg(.14)}
}));
