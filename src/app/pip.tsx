import React, { useEffect, useState } from 'react';
import { Animated, Easing, Image, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as Picker from 'expo-image-picker';
type Window = { x: number; y: number; scale: number };
const initial = ['photo-1519501025264-65ba15a82390','photo-1518391846015-55a9cc003b25','photo-1480714378408-67cf0d13bc1b'].map(id=>`https://images.unsplash.com/${id}?w=1200&q=85`);
export default function PhotoInPhoto() {
 const [photos,setPhotos]=useState(initial),[windows,setWindows]=useState<Window[]>(initial.map(()=>({x:.5,y:.5,scale:.35}))),[index,setIndex]=useState(0),[playing,setPlaying]=useState(false),[status,setStatus]=useState('Demo sequence · replace with your photos');
 const [progress]=useState(()=>new Animated.Value(0));
 const width=Math.min(useWindowDimensions().width-48,340),height=width*16/9;
 const last=index>=photos.length-1, window=windows[index]??{x:.5,y:.5,scale:.35};
 useEffect(()=>{progress.setValue(0);if(!playing||last)return;const animation=Animated.sequence([Animated.delay(700),Animated.timing(progress,{toValue:1,duration:2200,easing:Easing.inOut(Easing.cubic),useNativeDriver:false})]);animation.start(({finished})=>{if(finished){setIndex(i=>i+1);if(index+1>=photos.length-1)setPlaying(false);}});return()=>animation.stop();},[index,playing,last,progress,photos.length]);

 async function pick(){try{const result=await Picker.launchImageLibraryAsync({mediaTypes:['images'],allowsMultipleSelection:true,selectionLimit:8,quality:1});if(!result.canceled){if(result.assets.length<2){setStatus('Choose at least two photos for a nested sequence.');return;}setPlaying(false);setIndex(0);setPhotos(result.assets.map(a=>a.uri));setWindows(result.assets.map(()=>({x:.5,y:.5,scale:.35})));setStatus('Imported locally · tap the preview to position the window');}}catch{setStatus('Photo selection failed. Please try again.');}}
 function update(next:Partial<Window>){setPlaying(false);progress.setValue(0);setWindows(ws=>ws.map((w,i)=>i===index?{...w,...next}:w));}
 function scene(i:number,w:number,h:number):React.ReactNode {if(i<0)return null;const inset=windows[i-1];return <View style={{width:'100%',height:'100%',overflow:'hidden'}}><Image source={{uri:photos[i]}} resizeMode="cover" style={StyleSheet.absoluteFill}/>{i>0&&<View style={{position:'absolute',left:`${(inset.x-inset.scale/2)*100}%`,top:`${(inset.y-inset.scale/2)*100}%`,width:`${inset.scale*100}%`,height:`${inset.scale*100}%`}}>{scene(i-1,w*inset.scale,h*inset.scale)}</View>}</View>;}
 // Start with the current photo filling the screen; pull back to its window in the next scene.
 const left=progress.interpolate({inputRange:[0,1],outputRange:[-(window.x-window.scale/2)*width/window.scale,0]});
 const top=progress.interpolate({inputRange:[0,1],outputRange:[-(window.y-window.scale/2)*height/window.scale,0]});
 const zoom=progress.interpolate({inputRange:[0,1],outputRange:[1/window.scale,1]});
 return <SafeAreaView style={s.root}><ScrollView contentContainerStyle={s.body}>
 <Pressable onPress={()=>router.back()} style={s.button}><Text style={s.text}>← Carousel</Text></Pressable><Text style={s.kicker}>02 / PHOTO IN PHOTO</Text><Text style={s.title}>A world inside{'\n'}every photo.</Text><Text style={s.description}>Pull back through your photos, one window at a time.</Text>
 <View style={{width,height,overflow:'hidden',borderRadius:18,backgroundColor:'#302720'}}>
 {playing&&!last?<Animated.View style={{position:'absolute',left,top,width:Animated.multiply(zoom,width),height:Animated.multiply(zoom,height)}}><Animated.Image source={{uri:photos[index+1]}} style={{width:'100%',height:'100%'}} resizeMode="cover"/><Animated.View style={{position:'absolute',left:Animated.multiply(zoom,(window.x-window.scale/2)*width),top:Animated.multiply(zoom,(window.y-window.scale/2)*height),width:Animated.multiply(zoom,width*window.scale),height:Animated.multiply(zoom,height*window.scale),overflow:'hidden'}}><View style={{flex:1}}>{scene(index,width,height)}</View></Animated.View></Animated.View>:scene(index,width,height)}
 {!playing&&!last&&<Pressable accessibilityLabel="Set window position" style={StyleSheet.absoluteFill} onPress={e=>{const x=Math.max(window.scale/2,Math.min(1-window.scale/2,e.nativeEvent.locationX/width));const y=Math.max(window.scale/2,Math.min(1-window.scale/2,e.nativeEvent.locationY/height));update({x,y});}}><View pointerEvents="none" style={{position:'absolute',left:(window.x-window.scale/2)*width,top:(window.y-window.scale/2)*height,width:width*window.scale,height:height*window.scale,borderWidth:2,borderColor:'#ff6935',backgroundColor:'#ff693522'}}><Text style={s.windowLabel}>NEXT WINDOW</Text></View></Pressable>}
 </View><Text style={s.note}>{index+1} / {photos.length} · {last?'Final photo':playing?'Zooming out':'Tap to position the outgoing window'}</Text>
 <View style={s.row}><Pressable style={s.primary} onPress={()=>{if(playing){setPlaying(false);progress.setValue(0);}else{if(last)setIndex(0);setPlaying(true);}}}><Text style={s.dark}>{playing?'Pause':'▶ Play sequence'}</Text></Pressable><Pressable style={s.button} onPress={pick}><Text style={s.text}>＋ Photos</Text></Pressable></View>
 <ScrollView horizontal contentContainerStyle={s.row}>{photos.map((uri,i)=><Pressable key={`${uri}-${i}`} onPress={()=>{setPlaying(false);setIndex(i);}} style={{borderWidth:2,borderColor:index===i?'#ff6935':'transparent',borderRadius:9,padding:3}}><Image source={{uri}} style={{width:54,height:80,borderRadius:5}}/><Text style={s.note}>{i+1}</Text></Pressable>)}</ScrollView>
 <Text style={s.kicker}>WINDOW SIZE</Text><View style={s.row}>{[.22,.35,.5].map((scale,i)=><Pressable key={scale} disabled={last} style={[s.button,window.scale===scale&&{borderColor:'#ff6935'},last&&{opacity:.4}]} onPress={()=>update({scale,x:.5,y:.5})}><Text style={s.text}>{['Small','Medium','Large'][i]}</Text></Pressable>)}</View>
 <Text accessibilityLiveRegion="polite" style={s.note}>{status}</Text><View style={s.disclosure}><Text style={s.text}>Motion preview only</Text><Text style={s.description}>Video export is not available in this mobile prototype. Preview uses a steady zoom out with a short hold. Window settings apply per transition; size presets recenter it. Drafts are not saved.</Text></View>
 </ScrollView></SafeAreaView>;
}
const s=StyleSheet.create({root:{flex:1,backgroundColor:'#171512'},body:{padding:24,alignItems:'center',gap:16},title:{fontSize:38,lineHeight:42,letterSpacing:-1.5,color:'#f6f0e8',alignSelf:'flex-start'},kicker:{color:'#ff8b60',fontSize:10,letterSpacing:2,alignSelf:'flex-start',marginTop:10},description:{fontSize:14,color:'#aaa096',lineHeight:21,alignSelf:'flex-start'},text:{color:'#f6f0e8',fontSize:14},dark:{color:'#20140e',fontWeight:'700'},row:{flexDirection:'row',gap:10,alignItems:'center'},button:{padding:14,borderRadius:12,borderWidth:1,borderColor:'#494039'},primary:{padding:16,borderRadius:12,backgroundColor:'#ff6935'},note:{color:'#a99c90',fontSize:11,textAlign:'center',lineHeight:18},windowLabel:{fontSize:8,color:'#ffb38f',padding:4},disclosure:{padding:18,gap:8,backgroundColor:'#24201c',borderRadius:16}});



