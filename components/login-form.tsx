'use client';
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
export default function LoginForm(){
 const [email,setEmail]=useState(""); const [password,setPassword]=useState(""); const [busy,setBusy]=useState(false); const [message,setMessage]=useState("");
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setMessage("");const supabase=createClient();const {error}=await supabase.auth.signInWithPassword({email,password});setBusy(false);if(error){setMessage(error.message);return}window.location.href="/";}
 return <form onSubmit={submit}><div className="field"><label>Email</label><input type="email" required autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} placeholder="email@example.com"/></div><div className="field"><label>Mật khẩu</label><input type="password" required autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/></div>{message&&<p className="error">{message}</p>}<button className="btn" disabled={busy} style={{width:"100%"}}>{busy?"Đang đăng nhập...":"Đăng nhập"}</button><p className="muted" style={{fontSize:12}}>Tài khoản được chủ shop mời/tạo trong Supabase. Không mở đăng ký công khai.</p></form>
}
