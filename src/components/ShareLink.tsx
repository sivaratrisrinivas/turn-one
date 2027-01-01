"use client";
import {useState} from "react";
export default function ShareLink({url,label,testId}:{url:string;label:string;testId:string}){
  const [copied,setCopied]=useState(false);
  const copy=async()=>{try{await navigator.clipboard.writeText(url);setCopied(true)}catch{setCopied(false);}};
  return <div className="mt-3 rounded border border-cyan-400/25 bg-cyan-500/5 p-3">
    <label className="block text-xs font-semibold text-cyan-200">{label}
      <input data-testid={testId} readOnly value={url} onFocus={e=>e.currentTarget.select()} className="mt-2 w-full rounded border border-white/15 bg-[#090f17] p-2 font-mono text-xs text-slate-300" />
    </label>
    <button type="button" onClick={copy} className="mt-2 w-full rounded bg-cyan-400 px-3 py-2 text-sm font-bold text-[#071019]">{copied?"Copied":"Copy link"}</button>
    <p className="mt-1 text-[11px] text-slate-400">Send the link yourself. No sign-in or server needed.</p>
  </div>
}
