import express from 'express';
import {requirePermanentPassword} from '../../middlewares/access.js';
import {reject} from '../validation.js';
import {captureStore,maxBytes} from './storage.js';
import {register} from './common.js';
import {collectorApi} from './collector.js';
import {managementApi} from './management.js';
import {reviewApi} from './review.js';
import {deliveryApi} from './delivery.js';

export function stripRoutes(router,db,access,perUser,json) {
  const store=db.captureStore||captureStore();
  const staff=[access.authenticate,requirePermanentPassword,perUser];
  const onlyCollector=(req,res,next)=>{
    if(req.user.role!=='collector')reject(403,'collector_required','Collector access required.');
    next();
  };
  const pilot=(req,res,next)=>{
    if(req.user.role!=='admin')reject(403,'pilot_only','Private survey preview.');
    next();
  };
  const secured={security:'staffCookie',steps:[...staff,pilot]};
  const members={security:'consumerBearer',steps:[access.authenticateMobile,perUser,json,db.identity]};
  const readMember=(req,res,next)=>req.get('Authorization')
    ? access.authenticateMobile(req,res,next)
    : access.authenticate(req,res,()=>requirePermanentPassword(req,res,()=>pilot(req,res,next)));
  const reads=process.env.STRIP_ACCESS==='public'?{security:null,steps:[]}:
    process.env.STRIP_ACCESS==='members'?{security:'consumerBearer',steps:[readMember,perUser]}:secured;
  const route=register(router,{
    admin:{security:'staffCookie',steps:[...staff,json,db.identity,access.auditMutations]},
    collector:{security:'staffCookie',steps:[...staff,onlyCollector,json,express.raw({type:['image/jpeg','image/png'],limit:maxBytes}),db.identity]},
    reports:members,consumer:reads
  });
  managementApi(route,db);
  collectorApi(route,db,store);
  reviewApi(route,db,store);
  deliveryApi(route,db,store);
}
