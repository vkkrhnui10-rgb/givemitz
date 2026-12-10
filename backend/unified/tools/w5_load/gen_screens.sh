#!/bin/bash
# gen_screens.sh DB > screens.sql : campaign i=7, participant k=5, first group.
P="/usr/lib/postgresql/16/bin/psql -h /tmp/pg16-w5 -p 54335 -U postgres -d $1 -At"
read O C R PR <<< $($P -F' ' -c "select o.owner_id, z.c, z.r, z.p from zz_load_map z join campaigns ca on ca.id=z.c join organizations o on o.id=ca.organization_id where z.i=7 and z.k=5")
G=$($P -c "select id from campaign_groups where campaign_id='$C' order by created_at limit 1")
TOK=$(python3 -c "import hashlib;print(hashlib.md5(b'7:5').hexdigest()+hashlib.md5(b'5:7').hexdigest())")
sed -e "s#\$O#$O#g; s#\$C#$C#g; s#\$R#$R#g; s#\$PR#$PR#g; s#\$G#$G#g; s#\$TOK#$TOK#g" screens.tpl
