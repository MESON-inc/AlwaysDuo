// The visor. Eyes and mouth are drawn from numbers, so that they can blend freely.
Shader "AlwaysDuo/RobotFace"
{
    Properties
    {
        _Glow ("Glow", Color) = (0.25, 0.85, 1, 1)
        _Eyes ("Open, smile, brow", Vector) = (1, 0, 0, 0)
        _Mouth ("Curve, open", Vector) = (0.5, 0, 0, 0)
        _Look ("Look", Vector) = (0, 0, 0, 0)
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" }
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #include "UnityCG.cginc"

            fixed4 _Glow;
            float4 _Eyes, _Mouth, _Look;

            struct appdata
            {
                float4 vertex : POSITION;
                float3 normal : NORMAL;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct v2f
            {
                float4 pos : SV_POSITION;
                float3 local : TEXCOORD0;
                float3 normal : TEXCOORD1;
                float3 view : TEXCOORD2;
                UNITY_VERTEX_OUTPUT_STEREO
            };

            v2f vert(appdata v)
            {
                v2f o;
                UNITY_SETUP_INSTANCE_ID(v);
                UNITY_INITIALIZE_OUTPUT(v2f, o);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                o.pos = UnityObjectToClipPos(v.vertex);
                o.local = v.vertex.xyz * 2; // -1 to 1 on a Unity sphere
                o.normal = UnityObjectToWorldNormal(v.normal);
                o.view = WorldSpaceViewDir(v.vertex);
                return o;
            }

            // 1 inside. The edge is one pixel wide at any distance.
            float inside(float distance)
            {
                return saturate(0.5 - distance / max(fwidth(distance), 1e-5));
            }

            float ellipse(float2 p, float2 size)
            {
                return (length(p / size) - 1) * min(size.x, size.y);
            }

            float eye(float2 p, float side)
            {
                float height = 0.26 * max(_Eyes.x, 0.06);
                float shape = inside(ellipse(p, float2(0.135, height)));
                // Smiling: the cheek covers the lower part and leaves an arc.
                float cheek = inside(ellipse(p + float2(0, 0.30 - 0.16 * _Eyes.y), float2(0.24, 0.2)));
                shape *= 1 - cheek * saturate(_Eyes.y * 4);
                // Angry lids fall towards the nose, worried ones away from it.
                float lid = p.y - height * (1 - 0.55 * abs(_Eyes.z)) - p.x * side * 1.1 * _Eyes.z;
                shape *= 1 - inside(-lid) * step(0.02, abs(_Eyes.z));
                return shape;
            }

            float mouth(float2 p)
            {
                float width = 0.22 - 0.07 * _Mouth.y;
                float x = p.x / width;
                float bend = _Mouth.x * 0.13 * (x * x - 0.5);
                float thick = (0.024 + 0.11 * _Mouth.y) * sqrt(saturate(1 - x * x));
                return inside(max(abs(p.y - bend) - thick, abs(p.x) - width));
            }

            fixed4 frag(v2f i) : SV_Target
            {
                UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(i);
                float2 p = i.local.xy - float2(0.09, 0.07) * _Look.xy;
                float light = eye(p - float2(-0.36, 0.12), -1) + eye(p - float2(0.36, 0.12), 1);
                light += mouth(p - float2(0, -0.34));
                light *= step(0, i.local.z);
                float rim = pow(1 - saturate(dot(normalize(i.normal), normalize(i.view))), 4);
                fixed3 color = lerp(fixed3(0.006, 0.009, 0.014) + rim * 0.12, _Glow.rgb, saturate(light));
                return fixed4(color, 1);
            }
            ENDCG
        }
    }
}
