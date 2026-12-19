import { createSlice } from '@reduxjs/toolkit'

const pipelineSlice = createSlice({
    name: 'pipeline',
    initialState: {
        dealStages: [],
        leadStages: [],
        dealPipelines: [],
        leadPipelines: [],
        loading: false,
    },
    reducers: {
        setStages: (state, action) => {
            state.dealStages = action.payload
        },
        setDealStages: (state, action) => {
            state.dealStages = action.payload
        },
        setLeadStages: (state, action) => {
            state.leadStages = action.payload
        },
        setDealPipelines: (state, action) => {
            const list = Array.isArray(action.payload) ? action.payload : []
            state.dealPipelines = list
            if (list.length > 0 && Array.isArray(list[0].stages)) {
                state.dealStages = list[0].stages
            }
        },
        setLeadPipelines: (state, action) => {
            const list = Array.isArray(action.payload) ? action.payload : []
            state.leadPipelines = list
            if (list.length > 0 && Array.isArray(list[0].stages)) {
                state.leadStages = list[0].stages
            }
        },
        setLoading: (state, action) => {
            state.loading = action.payload
        }
    }
})

export const {
    setStages,
    setDealStages,
    setLeadStages,
    setDealPipelines,
    setLeadPipelines,
    setLoading,
} = pipelineSlice.actions
export default pipelineSlice.reducer
