import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { priceProductImageUrl, type MarketProduct } from '../lib/priceMarket';
import { priceProductIcons } from '../lib/priceProductIcons';

/** A local icon is always present, even while a retailer image loads or fails. */
export function PriceProductImage({ product, size=58 }: {product:MarketProduct;size?:number}) {
  const [loaded,setLoaded]=useState(false);
  const uri=product.image_url?priceProductImageUrl(product.image_url,size>80?384:160):null;
  const source=priceProductIcons[product.image_url ?? ''] ?? (uri?{uri}:null);
  useEffect(()=>setLoaded(false),[uri]);
  return <View style={{width:size,height:size,alignItems:'center',justifyContent:'center'}}>
    <View accessibilityLabel={`${product.name} icon`} style={{opacity:loaded?0:1}}><Ionicons name={product.category==='Beer'?'beer-outline':product.category==='Wine'?'wine-outline':'flask-outline'} color="#087F5B" size={Math.round(size*.5)}/></View>
    {source?<Image source={source} contentFit="contain" cachePolicy="disk" onLoad={()=>setLoaded(true)} onError={()=>setLoaded(false)} accessibilityLabel={product.name} style={{position:'absolute',width:size,height:size,opacity:loaded?1:0}}/>:null}
  </View>;
}
