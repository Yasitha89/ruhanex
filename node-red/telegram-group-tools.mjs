export function telegramGroupIds(env) {
  const raw=String(env.get('TELEGRAM_APPROVED_GROUP_IDS')||'').trim();
  if(!raw)return [];
  const ids=raw.split(',').map(id=>id.trim());
  // Backend configuration only. Invalid configuration fails closed.
  if(ids.length>20||ids.some(id=>!/^-[1-9]\d{0,18}$/.test(id)))return [];
  return [...new Set(ids)];
}

export function telegramGroupQuestion(message,env) {
  if(!['group','supergroup'].includes(message?.chat?.type)||!telegramGroupIds(env).includes(String(message.chat.id)))return null;
  if(message.sender_chat||message.from?.is_bot||!Number.isSafeInteger(message.from?.id)||message.from.id<=0||typeof message.text!=='string')return null;
  const username=String(env.get('TELEGRAM_BOT_USERNAME')||'').replace(/^@/,'');
  if(!/^[A-Za-z0-9_]{5,32}$/.test(username))return null;
  const text=message.text,entities=Array.isArray(message.entities)?message.entities:[];
  const botId=String(env.get('TELEGRAM_BOT_TOKEN')||'').split(':')[0];
  const mentions=entities.filter(e=>Number.isSafeInteger(e.offset)&&Number.isSafeInteger(e.length)&&e.offset>=0&&e.length>0&&e.offset+e.length<=text.length&&(
    e.type==='mention'&&text.slice(e.offset,e.offset+e.length).toLowerCase()==='@'+username.toLowerCase()||
    e.type==='text_mention'&&String(e.user?.id)===botId||
    e.type==='bot_command'&&text.slice(e.offset,e.offset+e.length).toLowerCase().endsWith('@'+username.toLowerCase())
  ));
  if(!mentions.length)return null;
  let question=text;
  for(const entity of [...mentions].sort((a,b)=>b.offset-a.offset)){
    const value=text.slice(entity.offset,entity.offset+entity.length);
    const replacement=entity.type==='bot_command'?value.split('@')[0]:'';
    question=question.slice(0,entity.offset)+replacement+question.slice(entity.offset+entity.length);
  }
  question=question.trim();
  // Only include a quoted report if it was actually sent by this bot.
  const quoted=message.reply_to_message;
  if(question&&!question.startsWith('/')&&quoted?.from?.is_bot===true&&String(quoted.from.id)===botId&&typeof quoted.text==='string'){
    question+='\n\nQuoted bot message for context:\n'+quoted.text.slice(0,1800);
  }
  return {question,chatId:String(message.chat.id),messageId:message.message_id,
    threadId:message.is_topic_message===true?message.message_thread_id:undefined};
}
