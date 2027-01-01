// The evening sky behind the window.
Shader "AlwaysDuo/Dusk"
{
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

            struct appdata
            {
                float4 vertex : POSITION;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct v2f
            {
                float4 pos : SV_POSITION;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_OUTPUT_STEREO
            };

            v2f vert(appdata v)
            {
                v2f o;
                UNITY_SETUP_INSTANCE_ID(v);
                UNITY_INITIALIZE_OUTPUT(v2f, o);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                o.pos = UnityObjectToClipPos(v.vertex);
                o.uv = v.uv;
                return o;
            }

            fixed4 frag(v2f i) : SV_Target
            {
                UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(i);
                float y = i.uv.y;
                float3 sky = lerp(float3(0.75, 0.26, 0.10), float3(0.34, 0.13, 0.20), smoothstep(0.25, 0.6, y));
                sky = lerp(sky, float3(0.07, 0.05, 0.14), smoothstep(0.5, 1, y));
                float hill = 0.22 + 0.05 * sin(i.uv.x * 9) + 0.02 * sin(i.uv.x * 31);
                return fixed4(y < hill ? float3(0.025, 0.018, 0.03) : sky, 1);
            }
            ENDCG
        }
    }
}
