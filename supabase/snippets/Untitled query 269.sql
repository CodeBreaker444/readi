update public.module_email_notification_config
   set notification_roles = (select array_agg(distinct r order by r)
                               from unnest(array_replace(notification_roles, 'PILOT', 'PIC')) r),
       updated_at = now()
 where 'PILOT' = any(notification_roles);