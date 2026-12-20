import { router } from 'expo-router';
import React, { useState } from 'react';
import { View, Text, Pressable, ScrollView, Image, StyleSheet, Dimensions, Alert, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Picker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as MediaLibrary from 'expo-media-library';
const samples = ['photo-1519501025264-65ba15a82390','photo-1518391846015-55a9cc003b25','photo-1480714378408-67cf0d13bc1b'];
const W = Math.min(Dimensions.get('window').width - 48, 430);
export default function Studio() {
 const [photo,setPhoto]=useState({uri:`https://images.unsplash.com/${samples[0]}?w=2400&q=85`,width:2400,height:1600});
 const [count,setCount]=useState(3); const [square,setSquare]=useState(false); const [preview,setPreview]=useState(false); const [busy,setBusy]=useState(false); const [message,setMessage]=useState('Your next story starts here.');
 const ratio=square?1:1.25; const strip=W*count; const height=W*ratio;
 async function pick(){try{const result=await Picker.launchImageLibraryAsync({mediaTypes:['images'],quality:1});if(!result.canceled){setPhoto(result.assets[0]);setMessage('Photo imported. Swipe across your canvas.');}}catch{setMessage('Could not open photos. Please try again.');}}
 async function save(){setBusy(true);try{
 if(Platform.OS==='web'){setMessage('Saving to Photos is available in the iOS app. Browser preview only.');return;}
 const permission=await MediaLibrary.requestPermissionsAsync(true);if(!permission.granted){setMessage('Allow photo access to save your slides.');return;}
 const scale=Math.max(1080*count/photo.width,1080*ratio/photo.height);const width=Math.round(photo.width*scale),h=Math.round(photo.height*scale);
 const base=ImageManipulator.manipulate(photo.uri);base.resize({width,height:h});const rendered=await base.renderAsync();const resized=await rendered.saveAsync({format:SaveFormat.JPEG});
 for(let i=0;i<count;i++){const ctx=ImageManipulator.manipulate(resized.uri);ctx.crop({originX:Math.floor((width-1080*count)/2)+i*1080,originY:Math.floor((h-1080*ratio)/2),width:1080,height:1080*ratio});const image=await ctx.renderAsync();const file=await image.saveAsync({format:SaveFormat.JPEG,compress:0.95});await MediaLibrary.Asset.create(file.uri);}
 setMessage(`${count} slides saved to Photos in order.`);
 }catch{Alert.alert('Export interrupted','Some slides may have saved. Check Photos before trying again.');}finally{setBusy(false);}}
 return <SafeAreaView style={s.root}><ScrollView contentContainerStyle={s.body}><View style={s.header}><Text style={s.logo}>stitcher<Text style={{color:'#ff6935'}}> /</Text></Text><Text style={s.badge}>MOBILE LAB</Text></View>
 <Pressable style={[s.secondary,{marginBottom:24}]} onPress={()=>router.push("/pip")}><Text style={s.control}>02 / Photo in Photo  ↗</Text></Pressable><Text style={s.eyebrow}>A LITTLE WIDER. A LOT MORE YOU.</Text><Text style={s.title}>One moment.{'\n'}Beyond the frame.</Text><Text style={s.subtitle}>Turn a photo into a seamless swipe.</Text>
 <View style={s.row}><Text style={s.label}>{preview?'SWIPE PREVIEW':'YOUR CANVAS'}</Text><Text style={s.muted}>{count} slides · {square?'1:1':'4:5'}</Text></View>
 <ScrollView horizontal pagingEnabled={preview} showsHorizontalScrollIndicator={false} style={{width:W,height,borderRadius:18,backgroundColor:'#292521'}}>
 <View style={{width:strip,height,overflow:'hidden'}}><Image source={{uri:photo.uri}} style={{width:strip,height}} resizeMode="cover"/>{Array.from({length:count},(_,i)=><View key={i} pointerEvents="none" style={{position:'absolute',left:i*W,top:0,bottom:0,width:W,borderRightWidth:preview?0:1,borderColor:'#ffffff88'}}><Text style={s.number}>{String(i+1).padStart(2,'0')}</Text></View>)}</View></ScrollView>
 <Text style={s.caption}>← {preview?'Swipe to feel the story':'Scroll to explore the continuous canvas'} →</Text>
 <View style={s.panel}><View style={s.row}><Text style={s.control}>Slides</Text><View style={s.options}>{[2,3,4,5].map(n=><Pressable accessibilityLabel={`${n} slides`} key={n} onPress={()=>setCount(n)} style={[s.chip,count===n&&s.active]}><Text style={s.control}>{n}</Text></Pressable>)}</View></View><View style={[s.row,{marginTop:18}]}><Text style={s.control}>Format</Text><View style={s.options}>{[false,true].map(v=><Pressable key={String(v)} onPress={()=>setSquare(v)} style={[s.chip,square===v&&s.active]}><Text style={s.control}>{v?'Square':'Portrait'}</Text></Pressable>)}</View></View></View>
 <View style={s.actions}><Pressable style={s.secondary} onPress={pick}><Text style={s.control}>＋ Add photo</Text></Pressable><Pressable style={s.secondary} onPress={()=>setPreview(!preview)}><Text style={s.control}>{preview?'Edit canvas':'▷ Preview'}</Text></Pressable></View>
 <Pressable disabled={busy} style={[s.export,busy&&{opacity:0.5}]} onPress={save}><Text style={s.exportText}>{busy?'Preparing slides…':`Export ${count} slides  ↗`}</Text></Pressable><Text accessibilityLiveRegion="polite" style={s.caption}>{message}</Text>
 <Text style={s.label}>TRY ANOTHER PERSPECTIVE</Text><View style={s.actions}>{samples.map((id,i)=><Pressable key={id} style={{flex:1}} onPress={()=>setPhoto({uri:`https://images.unsplash.com/${id}?w=2400&q=85`,width:2400,height:1600})}><Image source={{uri:`https://images.unsplash.com/${id}?w=400&q=70`}} style={{height:85,borderRadius:12}}/><Text style={s.caption}>{['After hours','City rhythm','Higher ground'][i]}</Text></Pressable>)}</View><Text style={s.footer}>Made on your phone. Kept on your phone.\nNo account. No uploads. Sample photos load online.</Text>
 </ScrollView></SafeAreaView>;
}
const s=StyleSheet.create({root:{flex:1,backgroundColor:'#171512'},body:{alignSelf:'center',width:W,paddingVertical:24,paddingBottom:40},header:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:42},logo:{fontSize:30,fontWeight:'800',color:'#f6f0e8',letterSpacing:-1.5},badge:{color:'#a79b8f',fontSize:10,letterSpacing:2,borderWidth:1,borderColor:'#494039',padding:8,borderRadius:20},eyebrow:{fontSize:9,letterSpacing:2,color:'#ff8b60',marginBottom:14},title:{color:'#f6f0e8',fontSize:42,lineHeight:45,fontWeight:'600',letterSpacing:-2},subtitle:{color:'#aaa096',fontSize:15,marginTop:14,marginBottom:32},row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:12},label:{color:'#b8ada2',fontSize:10,letterSpacing:2},muted:{color:'#92867b',fontSize:12},number:{color:'white',fontSize:11,margin:16,backgroundColor:'#17151299',padding:7,alignSelf:'flex-start',borderRadius:20},caption:{color:'#a99c90',fontSize:11,textAlign:'center',marginVertical:14,lineHeight:17},panel:{padding:18,backgroundColor:'#24201c',borderRadius:18,marginTop:8},control:{color:'#f3e9df',fontSize:14},options:{flexDirection:'row',gap:6},chip:{paddingHorizontal:14,paddingVertical:11,borderRadius:10,backgroundColor:'#332c26'},active:{backgroundColor:'#8c4028'},actions:{flexDirection:'row',gap:12,marginTop:16},secondary:{flex:1,alignItems:'center',padding:16,borderWidth:1,borderColor:'#494039',borderRadius:14},export:{backgroundColor:'#ff6935',padding:19,alignItems:'center',borderRadius:15,marginTop:14},exportText:{color:'#20140e',fontWeight:'700',fontSize:16},footer:{color:'#786f65',fontSize:11,textAlign:'center',lineHeight:19,marginTop:20}});


